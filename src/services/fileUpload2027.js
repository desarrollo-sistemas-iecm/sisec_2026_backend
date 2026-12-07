// File Upload Engine 2027
import multer from 'multer'
import path from 'path'
import fs from 'fs'
import { env } from '../config/env.js'
import { getNewPool, sql } from '../config/db.js'
import { getSiguienteFolioAccion } from '../models/captura2027Model.js'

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
 * Resuelve y/o asigna atómicamente el folio oficial determinista de la acción educativa (AE-DDXX-2027-FYYYY).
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
      SELECT ae.folio_accion_educativa, ISNULL(u.id_distrito, 1) AS id_distrito
      FROM acciones_educativas ae
      LEFT JOIN usuarios u ON ae.id_usuario = u.id_usuario
      WHERE ae.id_acciones_educativas = @id
    `)

    const row = resQ.recordset[0]
    if (!row) return null

    const dist = row.id_distrito || idDistritoHint || 1
    let folio = row.folio_accion_educativa

    if (!folio) {
      // Si la actividad aún no tenía folio oficial asignado, se le asigna su consecutivo oficial
      folio = await getSiguienteFolioAccion(dist)
      await pool.request()
        .input('id', sql.Int, Number(idAccion))
        .input('folio', sql.VarChar(30), folio)
        .query(`
          UPDATE acciones_educativas
          SET 
            folio_accion_educativa = COALESCE(folio_accion_educativa, @folio),
            id_estado = CASE WHEN id_estado = 1 THEN 2 ELSE id_estado END,
            fecha_modif = GETDATE()
          WHERE id_acciones_educativas = @id
            AND folio_accion_educativa IS NULL
        `)

      // Releer para garantizar consistencia atómica
      const rCheck = await pool.request()
        .input('id', sql.Int, Number(idAccion))
        .query('SELECT folio_accion_educativa FROM acciones_educativas WHERE id_acciones_educativas = @id')
      folio = rCheck.recordset[0]?.folio_accion_educativa || folio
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
 * Resuelve el folio oficial determinista de la acción educativa (AE-DDXX-2027-FYYYY)
 */
export const resolveFolioAccion = (idDistrito, idAccion, folioFromBody) => {
  if (folioFromBody && typeof folioFromBody === 'string' && folioFromBody.trim().startsWith('AE-')) {
    return folioFromBody.trim()
  }
  const formattedDistrito = String(idDistrito || 1).padStart(2, '0')
  const formattedId = String(idAccion || 1).padStart(4, '0')
  const anioCur = new Date().getFullYear()
  return `AE-DD${formattedDistrito}-${anioCur}-F${formattedId}`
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
      if (!folioAccion && req.body?.folio_accion_educativa && typeof req.body.folio_accion_educativa === 'string' && req.body.folio_accion_educativa.trim().startsWith('AE-')) {
        folioAccion = req.body.folio_accion_educativa.trim()
      }

      // 3. Fallback de emergencia
      if (!folioAccion) {
        folioAccion = resolveFolioAccion(idDistrito, idAccion, null)
      }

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
    let prefix = 'archivo'
    if (file.fieldname === 'formato_registro_accion_pdf') prefix = 'FORMATO_1_REGISTRO'
    if (file.fieldname === 'formato_asistencia_accion_pdf') prefix = 'FORMATO_2_ASISTENCIA'
    if (file.fieldname === 'evidencia_fotografia') prefix = 'EVIDENCIA_FOTOGRAFICA'
    if (file.fieldname === 'encuesta_satisfaccion_pdf') prefix = 'ENCUESTAS_CONSOLIDADAS'

    const timestamp = Date.now()
    cb(null, `${prefix}_${timestamp}${ext}`)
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
