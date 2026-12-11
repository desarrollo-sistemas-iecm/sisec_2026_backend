// Controlador de Captura, Evidencias y Encuestas 2027
import path from 'path'
import fs from 'fs'
import { env } from '../config/env.js'
import { getNewPool, sql } from '../config/db.js'
import { getCapturaByAccion, guardarCapturaInicial, finalizarAccion, actualizarCapturaFinalizada } from '../models/captura2027Model.js'
import { registrarEncuesta2027, listEncuestasPorAccion, getSiguienteFolioEncuesta, getSiguienteConsecutivoEncuesta } from '../models/encuestas2027Model.js'
import { isFechaHabilitada } from '../models/configFechasModel.js'
import { getIo } from '../socket.js'
import { logger } from '../config/logger.js'

/**
 * Función auxiliar para localizar un archivo recursivamente en uploads
 */
const findFileRecursively = (dir, target) => {
  if (!fs.existsSync(dir)) return null
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        const found = findFileRecursively(fullPath, target)
        if (found) return found
      } else if (entry.name === target) {
        return fullPath
      }
    }
  } catch (err) {
    // ignorar errores de lectura de directorio
  }
  return null
}

/**
 * Valida que una acción educativa pertenezca al distrito del usuario si es operador distrital (rol 1).
 * Superadmin (3) y Admin (2) tienen acceso global a todos los distritos.
 */
export const validarAccesoDistritoAccion = async (idAccion, reqUser) => {
  const rol = Number(reqUser?.permiso || reqUser?.idpermiso || reqUser?.id_tipousuario || 1)
  if (rol >= 2) return { permitido: true }

  const userDistrito = Number(reqUser?.idsede !== undefined && reqUser?.idsede !== null ? reqUser.idsede : (reqUser?.id_distrito || 0))
  const pool = await getNewPool()
  const reqQ = pool.request()
  reqQ.input('id', sql.Int, Number(idAccion))
  const resQ = await reqQ.query(`
    SELECT ae.id_acciones_educativas, ISNULL(u.id_distrito, 1) AS id_distrito
    FROM acciones_educativas ae
    INNER JOIN usuarios u ON ae.id_usuario = u.id_usuario
    WHERE ae.id_acciones_educativas = @id
  `)

  if (resQ.recordset.length === 0) {
    return { permitido: false, notFound: true, message: 'La actividad educativa solicitada no existe.' }
  }

  const accionDistrito = Number(resQ.recordset[0].id_distrito)
  if (accionDistrito !== userDistrito) {
    return {
      permitido: false,
      message: `Acceso restringido: Esta actividad pertenece a la Dirección Distrital ${accionDistrito}. Tu cuenta pertenece a la Dirección Distrital ${userDistrito}.`
    }
  }

  return { permitido: true, id_distrito: accionDistrito }
}

export const getCapturaDetailEndpoint = async (req, res, next) => {
  try {
    const { id } = req.params
    const authCheck = await validarAccesoDistritoAccion(id, req.user)
    if (!authCheck.permitido) {
      return res.status(authCheck.notFound ? 404 : 403).json({ success: false, message: authCheck.message })
    }

    const captura = await getCapturaByAccion(id)
    return res.json({ success: true, data: captura })
  } catch (error) {
    logger.error(`[CAPTURA_2027] Error al obtener detalle de captura: ${error.message}`)
    return next(error)
  }
}

export const postGuardarCapturaEndpoint = async (req, res, next) => {
  try {
    const { id } = req.params
    const authCheck = await validarAccesoDistritoAccion(id, req.user)
    if (!authCheck.permitido) {
      return res.status(authCheck.notFound ? 404 : 403).json({ success: false, message: authCheck.message })
    }

    const userPermiso = Number(req.user?.permiso || req.user?.idpermiso || 1)
    const id_distrito = req.user?.idsede || req.user?.id_distrito || 1

    // Validación estricta de mes cerrado en Captura usando la fecha real programada de la acción
    const poolCheck = await getNewPool()
    const accionCheckRes = await poolCheck.request()
      .input('id', sql.Int, Number(id))
      .query(`
        SELECT CONVERT(VARCHAR(10), ae.fecha_programada, 120) AS fecha_programada,
               ISNULL(u.id_distrito, 0) AS id_distrito
        FROM acciones_educativas ae
        LEFT JOIN usuarios u ON ae.id_usuario = u.id_usuario
        WHERE ae.id_acciones_educativas = @id
      `)
    const accionRow = accionCheckRes.recordset[0]
    const fechaReferencia = accionRow?.fecha_programada || req.body.fecha_programada || req.body.fecha_realizacion_accion
    const distritoReferencia = accionRow?.id_distrito || (userPermiso === 1 ? id_distrito : 0)

    if (fechaReferencia) {
      const habilitada = await isFechaHabilitada('captura', fechaReferencia, distritoReferencia)
      if (!habilitada) {
        return res.status(403).json({
          success: false,
          message: `La actividad con fecha ${fechaReferencia} corresponde a un mes pasado que se encuentra cerrado. Para capturar o editar actividades de meses anteriores, se requiere una habilitación activa de Captura.`
        })
      }
    }

    const files = req.files || {}
    const filenames = {
      formato_registro_accion_pdf: files.formato_registro_accion_pdf?.[0]?.filename || null,
      formato_asistencia_accion_pdf: files.formato_asistencia_accion_pdf?.[0]?.filename || null,
      evidencia_fotografia: files.evidencia_fotografia?.[0]?.filename || null
    }

    const result = await guardarCapturaInicial(id, req.body, filenames, id_distrito)

    // Notificación Socket.IO en tiempo real
    try {
      const io = getIo()
      io.emit('accion:capturada', {
        id_acciones_educativas: id,
        folio_accion_educativa: result.folio_accion_educativa,
        id_distrito,
        id_estado: 2,
        estado_accion: 'Capturada'
      })
    } catch (wsErr) {
      // ignore
    }

    return res.json({
      success: true,
      message: 'Información y evidencias guardadas correctamente. Folio de Acción asignado.',
      data: result
    })
  } catch (error) {
    logger.error(`[CAPTURA_2027] Error al guardar captura: ${error.message}`)
    return next(error)
  }
}

export const postFinalizarAccionEndpoint = async (req, res, next) => {
  try {
    const { id } = req.params
    const authCheck = await validarAccesoDistritoAccion(id, req.user)
    if (!authCheck.permitido) {
      return res.status(authCheck.notFound ? 404 : 403).json({ success: false, message: authCheck.message })
    }

    // Validar que el mes de la acción esté habilitado para Captura
    const poolCheck = await getNewPool()
    const accionCheckRes = await poolCheck.request()
      .input('id', sql.Int, Number(id))
      .query(`
        SELECT CONVERT(VARCHAR(10), ae.fecha_programada, 120) AS fecha_programada,
               ISNULL(u.id_distrito, 0) AS id_distrito
        FROM acciones_educativas ae
        LEFT JOIN usuarios u ON ae.id_usuario = u.id_usuario
        WHERE ae.id_acciones_educativas = @id
      `)
    const accionRow = accionCheckRes.recordset[0]
    if (accionRow?.fecha_programada) {
      const habilitada = await isFechaHabilitada('captura', accionRow.fecha_programada, accionRow.id_distrito || 0)
      if (!habilitada) {
        return res.status(403).json({
          success: false,
          message: `La actividad con fecha ${accionRow.fecha_programada} corresponde a un mes cerrado. Se requiere una habilitación activa de Captura para finalizarla.`
        })
      }
    }

    const files = req.files || {}
    const encuestaPdf = files.encuesta_satisfaccion_pdf?.[0]?.filename

    if (!encuestaPdf) {
      return res.status(400).json({
        success: false,
        message: 'Para finalizar la acción educativa es obligatorio subir el archivo PDF consolidado de Encuestas de Satisfacción (Archivo 4).'
      })
    }

    const result = await finalizarAccion(id, encuestaPdf)

    // Notificación Socket.IO
    try {
      const io = getIo()
      io.emit('accion:finalizada', {
        id_acciones_educativas: id,
        id_estado: 3,
        estado_accion: 'Finalizada'
      })
    } catch (wsErr) {
      // ignore
    }

    return res.json({
      success: true,
      message: 'Acción educativa finalizada con éxito.',
      data: result
    })
  } catch (error) {
    logger.error(`[CAPTURA_2027] Error al finalizar acción: ${error.message}`)
    return next(error)
  }
}

/**
 * Actualizar acción educativa finalizada (id_estado = 3):
 * - Si pertenece al mes vigente: actualiza modalidad, fecha, hora inicio, hora fin, matriz y archivos.
 * - Si pertenece a un mes pasado habilitado por excepción: actualiza modalidad, fecha, hora inicio, hora fin y los 3 archivos;
 *   NO permite modificar la matriz sociodemográfica en esa habilitación extemporánea.
 */
export const putActualizarCapturaEndpoint = async (req, res, next) => {
  try {
    const { id } = req.params
    const authCheck = await validarAccesoDistritoAccion(id, req.user)
    if (!authCheck.permitido) {
      return res.status(authCheck.notFound ? 404 : 403).json({ success: false, message: authCheck.message })
    }

    const userPermiso = Number(req.user?.permiso || req.user?.idpermiso || req.user?.id_tipousuario || 1)
    const id_distrito = req.user?.idsede || req.user?.id_distrito || 1

    const poolCheck = await getNewPool()
    const accionCheckRes = await poolCheck.request()
      .input('id', sql.Int, Number(id))
      .query(`
        SELECT
          ae.id_estado,
          ae.folio_accion_educativa,
          CONVERT(VARCHAR(10), ae.fecha_programada, 120) AS fecha_programada,
          ISNULL(u.id_distrito, 0) AS id_distrito
        FROM acciones_educativas ae
        LEFT JOIN usuarios u ON ae.id_usuario = u.id_usuario
        WHERE ae.id_acciones_educativas = @id
      `)

    const accionRow = accionCheckRes.recordset[0]
    if (!accionRow) {
      return res.status(404).json({ success: false, message: 'Acción educativa no encontrada.' })
    }

    const fechaReferencia = accionRow.fecha_programada || req.body.fecha_realizacion_accion
    const distritoReferencia = accionRow.id_distrito || (userPermiso === 1 ? id_distrito : 0)

    if (fechaReferencia) {
      const habilitada = await isFechaHabilitada('captura', fechaReferencia, distritoReferencia)
      if (!habilitada) {
        return res.status(403).json({
          success: false,
          message: `La actividad con fecha ${fechaReferencia} corresponde a un mes cerrado. Se requiere una habilitación activa de Captura para actualizarla.`
        })
      }
    }

    // Determinar en servidor si corresponde a un mes pasado (en cuyo caso la matriz queda bloqueada)
    let esMesPasado = false
    if (accionRow.fecha_programada) {
      const [y, m] = String(accionRow.fecha_programada).split('-').map(Number)
      const nowParts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Mexico_City',
        year: 'numeric',
        month: '2-digit'
      }).formatToParts(new Date())
      const curY = Number(nowParts.find(p => p.type === 'year')?.value)
      const curM = Number(nowParts.find(p => p.type === 'month')?.value)
      if (y < curY || (y === curY && m < curM)) {
        esMesPasado = true
      }
    }

    const files = req.files || {}
    const filenames = {
      formato_registro_accion_pdf: files.formato_registro_accion_pdf?.[0]?.filename || null,
      formato_asistencia_accion_pdf: files.formato_asistencia_accion_pdf?.[0]?.filename || null,
      evidencia_fotografia: files.evidencia_fotografia?.[0]?.filename || null,
      encuesta_satisfaccion_pdf: files.encuesta_satisfaccion_pdf?.[0]?.filename || null
    }

    const result = await actualizarCapturaFinalizada(id, req.body, filenames, {
      omitirMatriz: esMesPasado
    })

    try {
      const io = getIo()
      io.emit('accion:actualizada', {
        id_acciones_educativas: Number(id),
        folio_accion_educativa: accionRow.folio_accion_educativa,
        id_distrito: distritoReferencia,
        id_estado: 3,
        estado_accion: 'Finalizada',
        matriz_bloqueada: esMesPasado
      })
    } catch (wsErr) {
      // ignore
    }

    return res.json({
      success: true,
      message: esMesPasado
        ? 'Acción actualizada correctamente (modalidad, fecha, horarios y archivos; matriz preservada por ser mes pasado habilitado).'
        : 'Acción educativa actualizada correctamente.',
      data: result
    })
  } catch (error) {
    logger.error(`[CAPTURA_2027] Error al actualizar acción finalizada: ${error.message}`)
    return next(error)
  }
}

export const postEncuestaAccionEndpoint = async (req, res, next) => {
  try {
    const { id } = req.params
    const authCheck = await validarAccesoDistritoAccion(id, req.user)
    if (!authCheck.permitido) {
      return res.status(authCheck.notFound ? 404 : 403).json({ success: false, message: authCheck.message })
    }

    const id_distrito = req.user?.idsede || req.user?.id_distrito || 1

    const {
      folio_accion_educativa,
      clave_accion,
      nombre_accion,
      tipo_encuesta,
      p1_edad_persona_asistente,
      id_genero,
      genero_texto,
      p3, p4, p5, p6, p7, p8
    } = req.body

    if (!p1_edad_persona_asistente || Number(p1_edad_persona_asistente) < 1 || Number(p1_edad_persona_asistente) > 120) {
      return res.status(400).json({ success: false, message: 'La edad de la persona asistente debe ser un número válido entre 1 y 120.' })
    }
    if (!id_genero) {
      return res.status(400).json({ success: false, message: 'El género de la persona asistente es obligatorio.' })
    }
    if (!p3 || !p4 || !p5 || !p6 || !p7 || !p8) {
      return res.status(400).json({ success: false, message: 'Todas las preguntas del cuestionario de satisfacción son obligatorias.' })
    }

    const regResult = await registrarEncuesta2027({
      id_acciones_educativas: Number(id),
      id_distrito,
      folio_accion_educativa,
      tipo_encuesta,
      p1_edad_persona_asistente,
      id_genero,
      p3, p4, p5, p6, p7, p8
    })

    // Socket.IO broadcast
    try {
      const io = getIo()
      io.emit('encuesta:registrada', {
        id_acciones_educativas: id,
        folio_accion_educativa,
        folio_encuesta: regResult.folio_encuesta,
        consecutivo: regResult.consecutivo_encuesta
      })
    } catch (wsErr) {
      // ignore
    }

    return res.status(201).json({
      success: true,
      message: `Encuesta registrada con éxito (Consecutivo ${regResult.consecutivo_encuesta}).`,
      data: regResult
    })
  } catch (error) {
    logger.error(`[CAPTURA_2027] Error al registrar encuesta: ${error.message}`)
    return next(error)
  }
}

export const getEncuestasAccionEndpoint = async (req, res, next) => {
  try {
    const { id } = req.params
    const rol = Number(req.user?.permiso || req.user?.idpermiso || req.user?.id_tipousuario || 1)
    const isPrivileged = rol >= 2

    // Si no es admin ni superadmin, validar que la acción pertenezca estrictamente a su distrito
    if (!isPrivileged) {
      const userDistrito = Number(req.user?.idsede || req.user?.id_distrito || 0)
      const pool = await getNewPool()
      const checkReq = pool.request()
      checkReq.input('id', sql.Int, Number(id))
      const checkRes = await checkReq.query(`
        SELECT u.id_distrito
        FROM acciones_educativas ae
        INNER JOIN usuarios u ON ae.id_usuario = u.id_usuario
        WHERE ae.id_acciones_educativas = @id
      `)
      if (checkRes.recordset.length > 0) {
        const accionDistrito = Number(checkRes.recordset[0].id_distrito)
        if (accionDistrito !== userDistrito) {
          return res.status(403).json({
            success: false,
            message: 'No tienes permiso para consultar las encuestas de otro órgano distrital.'
          })
        }
      }
    }

    const data = await listEncuestasPorAccion(id)

    // Obtener datos de la acción para generar el folio oficial consecutivo
    let accionDistrito = req.user?.id_distrito || req.user?.idsede || 1
    let folioAccion = ''
    const pool = await getNewPool()
    const distReq = pool.request()
    distReq.input('id', sql.Int, Number(id))
    const distRes = await distReq.query(`
      SELECT ae.folio_accion_educativa, ISNULL(u.id_distrito, 1) AS id_distrito
      FROM acciones_educativas ae
      LEFT JOIN usuarios u ON ae.id_usuario = u.id_usuario
      WHERE ae.id_acciones_educativas = @id
    `)
    if (distRes.recordset.length > 0) {
      accionDistrito = Number(distRes.recordset[0].id_distrito)
      folioAccion = distRes.recordset[0].folio_accion_educativa || ''
    }

    const siguienteConsecutivo = await getSiguienteConsecutivoEncuesta(Number(id))
    const siguienteFolio = await getSiguienteFolioEncuesta(Number(id), folioAccion, accionDistrito, siguienteConsecutivo)

    return res.json({ 
      success: true, 
      data,
      siguiente_consecutivo: siguienteConsecutivo,
      siguiente_folio: siguienteFolio
    })
  } catch (error) {
    logger.error(`[CAPTURA_2027] Error al listar encuestas de la acción: ${error.message}`)
    return next(error)
  }
}

export const getArchivoCapturaEndpoint = async (req, res, next) => {
  try {
    const { id, tipo } = req.params
    const authCheck = await validarAccesoDistritoAccion(id, req.user)
    if (!authCheck.permitido) {
      return res.status(authCheck.notFound ? 404 : 403).json({ success: false, message: authCheck.message })
    }

    const captura = await getCapturaByAccion(id)
    if (!captura) {
      return res.status(404).json({ success: false, message: 'Expediente no encontrado.' })
    }

    let fieldName = null
    const tipoStr = String(tipo).toLowerCase()

    if (tipoStr === '1' || tipoStr === 'archivo1' || tipoStr === 'formato_registro_accion_pdf' || tipoStr === 'registro') {
      fieldName = 'formato_registro_accion_pdf'
    } else if (tipoStr === '2' || tipoStr === 'archivo2' || tipoStr === 'formato_asistencia_accion_pdf' || tipoStr === 'asistencia') {
      fieldName = 'formato_asistencia_accion_pdf'
    } else if (tipoStr === '3' || tipoStr === 'archivo3' || tipoStr === 'evidencia_fotografia' || tipoStr === 'foto' || tipoStr === 'fotografia') {
      fieldName = 'evidencia_fotografia'
    } else if (tipoStr === '4' || tipoStr === 'archivo4' || tipoStr === 'encuesta_satisfaccion_pdf' || tipoStr === 'encuesta' || tipoStr === 'encuestas') {
      fieldName = 'encuesta_satisfaccion_pdf'
    }

    if (!fieldName) {
      return res.status(400).json({ success: false, message: 'Tipo de archivo no válido.' })
    }

    const filename = captura[fieldName]
    if (!filename) {
      return res.status(404).json({ success: false, message: 'El archivo solicitado no se encuentra adjunto en este expediente.' })
    }

    const uploadsBase = path.resolve(process.cwd(), env.uploadPath || './uploads')
    const filePath = findFileRecursively(uploadsBase, filename)

    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({ success: false, message: `El archivo físico '${filename}' no fue localizado en el servidor.` })
    }

    const ext = path.extname(filePath).toLowerCase()
    let contentType = 'application/octet-stream'
    if (ext === '.pdf') contentType = 'application/pdf'
    else if (ext === '.jpg' || ext === '.jpeg') contentType = 'image/jpeg'
    else if (ext === '.png') contentType = 'image/png'

    res.setHeader('Content-Type', contentType)
    res.setHeader('Content-Disposition', `inline; filename="${path.basename(filePath)}"`)
    return res.sendFile(path.resolve(filePath))
  } catch (error) {
    logger.error(`[CAPTURA_2027] Error al servir archivo de captura: ${error.message}`)
    return next(error)
  }
}
