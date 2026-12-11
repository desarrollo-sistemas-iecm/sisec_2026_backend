// File Upload Engine 2027
import multer from 'multer'
import path from 'path'
import fs from 'fs'
import { env } from '../config/env.js'
import { getNewPool, sql } from '../config/db.js'
import { getSiguienteFolioAccion, getFechaActualCdmxDdmmaa } from '../models/captura2027Model.js'

/**
 * Asegura la existencia de la ruta de carpetas
 */
export const ensureDirectoryExists = (dirPath) => {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true })
  }
}

/**
 * Resuelve la ruta física para los archivos de una acción educativa
 * Estructura: uploads/2027/DD{distrito}/{folio_accion}/
 */
export const resolveAccionFolderPath = (idDistrito, folioAccion) => {
  const distritoKey = `DD${parseInt(idDistrito || 1, 10)}`
  const cleanFolio = (folioAccion || 'TEMP_ACCION').replace(/[^a-zA-Z0-9_-]/g, '_')
  const folder = path.join(process.cwd(), env.uploadPath, '2027', distritoKey, cleanFolio)
  ensureDirectoryExists(folder)
  ensureDirectoryExists(path.join(folder, 'Encuestas'))
  return folder
}

/**
 * Auto-consolida y migra archivos de carpetas huérfanas creadas por error con el ID de BD (p. ej. F0359, F0360)
 * hacia la carpeta oficial con el folio institucional (p. ej. AE-DD03-2027-F0001).
 */
export const consolidarCarpetaAccionSiExiste = (idDistrito, idAccion, folioOficial) => {
  try {
    if (!idAccion || !folioOficial) return
    const distritoKey = `DD${parseInt(idDistrito || 1, 10)}`
    const anioCur = new Date().getFullYear()
    const oldFolioFallback = `AE-DD${String(idDistrito || 1).padStart(2, '0')}-${anioCur}-F${String(idAccion).padStart(4, '0')}`
    if (oldFolioFallback === folioOficial) return

    const oldDir = path.join(process.cwd(), env.uploadPath, '2027', distritoKey, oldFolioFallback)
    const officialDir = path.join(process.cwd(), env.uploadPath, '2027', distritoKey, folioOficial)

    if (fs.existsSync(oldDir)) {
      ensureDirectoryExists(officialDir)
      const entries = fs.readdirSync(oldDir, { withFileTypes: true })
      for (const entry of entries) {
        const src = path.join(oldDir, entry.name)
        const dest = path.join(officialDir, entry.name)
        if (entry.isFile()) {
          fs.copyFileSync(src, dest)
          fs.unlinkSync(src)
        } else if (entry.isDirectory() && entry.name === 'Encuestas') {
          const subDest = path.join(officialDir, 'Encuestas')
          ensureDirectoryExists(subDest)
          const subEntries = fs.readdirSync(src)
          for (const s of subEntries) {
            fs.copyFileSync(path.join(src, s), path.join(subDest, s))
            fs.unlinkSync(path.join(src, s))
          }
          try { fs.rmdirSync(src) } catch (e) {}
        }
      }
      try { fs.rmdirSync(oldDir) } catch (e) {}
    }
  } catch (err) {
    console.warn('[FILE_UPLOAD_2027] Error al consolidar carpeta huérfana:', err.message)
  }
}

/**
 * Resuelve y/o asigna atómicamente el folio oficial de la acción educativa (F0010-DD01-AE17-251126).
 * Consulta la base de datos para asegurar congruencia 100% y nunca crear carpetas con el ID interno.
 */
export const obtenerOAsignarFolioAccion = async (idAccion, idDistritoHint) => {
  if (!idAccion) return null

  try {
    const pool = await getNewPool()
    const checkTable = await pool.request().query(`
      SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'acciones_educativas'
    `)
    if (checkTable.recordset.length === 0) return null

    const reqQ = pool.request()
    reqQ.input('id', sql.Int, Number(idAccion))
    const resQ = await reqQ.query(`
      SELECT
        ae.folio_accion_educativa,
        ISNULL(u.id_distrito, 0) AS id_distrito,
        ca.clave_accion,
        CONVERT(VARCHAR(10), ae.fecha_programada, 120) AS fecha_programada
      FROM acciones_educativas ae
      LEFT JOIN usuarios u ON ae.id_usuario = u.id_usuario
      LEFT JOIN cat_acciones ca ON ae.id_accion = ca.id_accion
      WHERE ae.id_acciones_educativas = @id
    `)

    const row = resQ.recordset[0]
    if (!row) return null

    const dist = row.id_distrito ?? idDistritoHint ?? 1
    let folio = String(row.folio_accion_educativa || '').trim()

    if (!folio || folio.toLowerCase() === 'sin folio') {
      // Si la actividad aún no tenía folio oficial asignado, se le asigna su consecutivo oficial final
      folio = await getSiguienteFolioAccion(dist, row.clave_accion, row.fecha_programada)
      await pool.request()
        .input('id', sql.Int, Number(idAccion))
        .input('folio', sql.VarChar(30), folio)
        .query(`
          UPDATE acciones_educativas
          SET 
            folio_accion_educativa = COALESCE(NULLIF(LTRIM(RTRIM(folio_accion_educativa)), ''), @folio),
            id_estado = CASE WHEN id_estado = 1 THEN 2 ELSE id_estado END,
            fecha_modif = GETDATE()
          WHERE id_acciones_educativas = @id
            AND (folio_accion_educativa IS NULL OR LTRIM(RTRIM(folio_accion_educativa)) = '' OR LOWER(LTRIM(RTRIM(folio_accion_educativa))) = 'sin folio')
        `)

      // Releer para garantizar consistencia atómica
      const rCheck = await pool.request()
        .input('id', sql.Int, Number(idAccion))
        .query('SELECT folio_accion_educativa FROM acciones_educativas WHERE id_acciones_educativas = @id')
      folio = String(rCheck.recordset[0]?.folio_accion_educativa || '').trim() || folio
    }

    // Auto-consolidar por si existiera residuo en disco con el id antiguo
    consolidarCarpetaAccionSiExiste(dist, idAccion, folio)

    return { folio, id_distrito: dist }
  } catch (err) {
    console.error('[FILE_UPLOAD_2027] Error al resolver/asignar folio de acción:', err.message)
    return null
  }
}

/**
 * Resuelve el folio oficial de la acción educativa (acepta nuevo formato F0010-DD01-AE17-251126 y legado AE-...)
 */
export const resolveFolioAccion = (idDistrito, idAccion, folioFromBody) => {
  const clean = typeof folioFromBody === 'string' ? folioFromBody.trim() : ''
  if (clean && (/^F\d{4}-/i.test(clean) || /^AE-/i.test(clean))) {
    return clean
  }
  const distCode = Number(idDistrito) === 0 ? 'CEN' : `DD${String(idDistrito || 1).padStart(2, '0')}`
  const formattedId = String(idAccion || 1).padStart(4, '0')
  const { ddmmaa } = getFechaActualCdmxDdmmaa()
  return `F${formattedId}-${distCode}-AE00-${ddmmaa}`
}

/**
 * Almacenamiento Multer dinámico para evidencias 2027
 */
const storage2027 = multer.diskStorage({
  destination: async (req, file, cb) => {
    try {
      const idAccion = req.params?.id || req.body?.id_acciones_educativas
      let folioAccion = req.folio_accion_educativa
      let idDistrito = req.id_distrito_accion || req.user?.idsede || req.user?.id_distrito || req.body?.id_distrito || 1

      // 1. Resolver el folio oficial directamente de la base de datos si aún no está en req
      if (!folioAccion && idAccion) {
        const info = await obtenerOAsignarFolioAccion(idAccion, idDistrito)
        if (info) {
          folioAccion = info.folio
          idDistrito = info.id_distrito
          req.folio_accion_educativa = folioAccion
          req.id_distrito_accion = idDistrito
        }
      }

      // 2. Si venía en el cuerpo explícitamente y es un folio oficial válido
      const bodyFolio = typeof req.body?.folio_accion_educativa === 'string' ? req.body.folio_accion_educativa.trim() : ''
      if (!folioAccion && bodyFolio && (/^F\d{4}-/i.test(bodyFolio) || /^AE-/i.test(bodyFolio))) {
        folioAccion = bodyFolio
      }

      // 3. Fallback de emergencia
      if (!folioAccion) {
        folioAccion = resolveFolioAccion(idDistrito, idAccion, null)
      }

      req.folio_accion_educativa = folioAccion
      req.id_distrito_accion = idDistrito

      let folderPath = resolveAccionFolderPath(idDistrito, folioAccion)

      // El archivo de encuestas consolidadas se guarda exclusivamente dentro de la subcarpeta Encuestas
      if (file.fieldname === 'encuesta_satisfaccion_pdf') {
        folderPath = path.join(folderPath, 'Encuestas')
        ensureDirectoryExists(folderPath)
      }

      cb(null, folderPath)
    } catch (error) {
      cb(error)
    }
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase()
    const folioClean = String(req.folio_accion_educativa || 'SIN_FOLIO').trim().replace(/[^a-zA-Z0-9_-]/g, '_')
    let tipo = 'DOC'
    if (file.fieldname === 'formato_registro_accion_pdf') tipo = 'F1'
    if (file.fieldname === 'formato_asistencia_accion_pdf') tipo = 'F2'
    if (file.fieldname === 'evidencia_fotografia') tipo = 'EF'
    if (file.fieldname === 'encuesta_satisfaccion_pdf') tipo = 'ES'

    // Formato oficial: F1-F0010-DD01-AE17-251126.pdf | EF-F0010-DD01-AE17-251126.jpg | ES-F0010-DD01-AE17-251126.pdf
    cb(null, `${tipo}-${folioClean}${ext}`)
  }
})

/**
 * Validador de tipos y límites: 10MB para formatos y foto, 20MB para consolidado de encuestas
 */
const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase()
  if (file.fieldname === 'evidencia_fotografia') {
    if (!['.jpg', '.jpeg', '.png'].includes(ext)) {
      return cb(new Error('La evidencia fotográfica debe ser un archivo de imagen válido (.jpg o .png).'))
    }
  } else {
    if (ext !== '.pdf') {
      return cb(new Error('Los formatos y encuestas deben subirse exclusivamente en formato PDF.'))
    }
  }
  cb(null, true)
}

export const uploadEvidencias2027 = multer({
  storage: storage2027,
  limits: {
    fileSize: 20 * 1024 * 1024 // 20 MB máx absoluto
  },
  fileFilter
})
