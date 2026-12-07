// Notificaciones model for SISEC CC 2027
import { getNewPool, sql } from '../config/db.js'

export const getNotificaciones = async (idsede, idusuario, idpermiso) => {
  try {
    const pool = await getNewPool()
    const request = pool.request()

    request.input('idsede', sql.Int, Number(idsede) || 0)
    request.input('idusuario', sql.Int, Number(idusuario) || 0)
    request.input('idpermiso', sql.Int, Number(idpermiso) || 1)

    const result = await request.query(`
      SELECT TOP 50 
        id_mensaje AS id,
        estado_solicitud AS tipo,
        titulo,
        ISNULL(NULLIF(LTRIM(RTRIM(comentario_adicional)), ''), mensaje_base) AS mensaje,
        ISNULL(id_distrito_origen, 0) AS idsede_origen,
        ISNULL(id_distrito_destino, 0) AS idsede_destino,
        ISNULL(id_usuario_destino, 0) AS idusuario_destino,
        CASE WHEN leido = 1 THEN 1 ELSE 0 END AS leida,
        CONVERT(VARCHAR(19), fecha_envio, 120) AS fecha_creacion
      FROM mensajes_notificaciones mn
      WHERE mn.status = 1
        AND (
          (
            @idpermiso = 1
            AND (mn.id_usuario_origen IS NULL OR mn.id_usuario_origen <> @idusuario)
            AND (mn.id_distrito_origen IS NULL OR mn.id_distrito_origen <> @idsede)
            AND (mn.id_tipousuario_destino IS NULL OR mn.id_tipousuario_destino = 1)
            AND (
              mn.id_usuario_destino = @idusuario
              OR (@idsede > 0 AND mn.id_distrito_destino = @idsede)
              OR (
                mn.id_tipousuario_destino = 1
                AND (mn.id_distrito_destino IS NULL OR mn.id_distrito_destino = 0)
              )
            )
          )
          OR
          (
            @idpermiso = 2
            AND (mn.id_usuario_origen IS NULL OR mn.id_usuario_origen <> @idusuario)
            AND (
              mn.id_tipousuario_destino = 2
              OR mn.id_usuario_destino = @idusuario
            )
            AND ISNULL(mn.id_tipousuario_destino, 0) <> 1
          )
          OR
          (
            @idpermiso >= 3
            AND (mn.id_usuario_origen IS NULL OR mn.id_usuario_origen <> @idusuario)
            AND (
              mn.id_tipousuario_destino IN (2, 3)
              OR mn.id_usuario_destino = @idusuario
            )
            AND ISNULL(mn.id_tipousuario_destino, 0) <> 1
          )
        )
      ORDER BY fecha_envio DESC
    `)

    return result.recordset
  } catch (error) {
    return []
  }
}

export const getSolicitudesPendientes = async () => {
  try {
    const pool = await getNewPool()
    const result = await pool.request().query(`
      SELECT 
        id_mensaje AS id,
        estado_solicitud AS tipo,
        titulo,
        ISNULL(comentario_adicional, mensaje_base) AS mensaje,
        ISNULL(id_distrito_origen, 0) AS idsede_origen,
        CASE WHEN leido = 1 THEN 1 ELSE 0 END AS leida,
        CONVERT(VARCHAR(19), fecha_envio, 120) AS fecha_creacion
      FROM mensajes_notificaciones
      WHERE estado_solicitud = 'PENDIENTE' AND (leido = 0 OR leido IS NULL)
      ORDER BY fecha_envio ASC
    `)

    return result.recordset
  } catch (error) {
    return []
  }
}

export const marcarComoLeida = async (id, idsede, idusuario) => {
  try {
    const pool = await getNewPool()
    const request = pool.request()
    request.input('id', sql.Int, id)
    await request.query(`
      UPDATE mensajes_notificaciones
      SET leido = 1, fecha_lectura = GETDATE()
      WHERE id_mensaje = @id
    `)
  } catch (error) {}
}

export const marcarTodasComoLeidas = async (idsede, idusuario, idpermiso = 1) => {
  try {
    const pool = await getNewPool()
    const request = pool.request()
    const permisoNum = Number(idpermiso) || 1
    const sedeNum = Number(idsede) || 0
    const userNum = Number(idusuario) || 0

    request.input('idsede', sql.Int, sedeNum)
    request.input('idusuario', sql.Int, userNum)
    request.input('idpermiso', sql.Int, permisoNum)

    await request.query(`
      UPDATE mensajes_notificaciones
      SET leido = 1, fecha_lectura = COALESCE(fecha_lectura, GETDATE())
      WHERE leido = 0
        AND status = 1
        AND (
          (
            @idpermiso = 1
            AND (id_usuario_origen IS NULL OR id_usuario_origen <> @idusuario)
            AND (id_distrito_origen IS NULL OR id_distrito_origen <> @idsede)
            AND (id_tipousuario_destino IS NULL OR id_tipousuario_destino = 1)
            AND (
              id_usuario_destino = @idusuario
              OR (@idsede > 0 AND id_distrito_destino = @idsede)
              OR (id_tipousuario_destino = 1 AND (id_distrito_destino IS NULL OR id_distrito_destino = 0))
            )
          )
          OR
          (
            @idpermiso = 2
            AND (id_usuario_origen IS NULL OR id_usuario_origen <> @idusuario)
            AND (id_tipousuario_destino = 2 OR id_usuario_destino = @idusuario)
            AND ISNULL(id_tipousuario_destino, 0) <> 1
          )
          OR
          (
            @idpermiso >= 3
            AND (id_usuario_origen IS NULL OR id_usuario_origen <> @idusuario)
            AND (id_tipousuario_destino IN (2, 3) OR id_usuario_destino = @idusuario)
            AND ISNULL(id_tipousuario_destino, 0) <> 1
          )
        )
    `)
  } catch (error) {}
}

export const crearNotificacion = async (payload) => {
  try {
    const pool = await getNewPool()
    const request = pool.request()

    const tipoRaw = String(payload.tipo || 'INFORMATIVA').trim()
    const esSolicitud = tipoRaw === 'solicitud_fecha' || tipoRaw === 'solicitud_archivo' || tipoRaw === 'PENDIENTE'
    const esAvisoDistrital = tipoRaw === 'fecha_habilitada' || tipoRaw === 'archivo_formatos_actualizado'

    // Inferir destinatario según tipo si no fue provisto explícitamente
    const idTipoDestino = payload.id_tipousuario_destino != null
      ? Number(payload.id_tipousuario_destino)
      : (esSolicitud ? 2 : (esAvisoDistrital ? 1 : 3))

    const rawDistritoOrigen = payload.id_distrito_origen !== undefined
      ? payload.id_distrito_origen
      : (esSolicitud ? payload.idsede_origen : null)
    const idDistritoOrigen = Number(rawDistritoOrigen) > 0 ? Number(rawDistritoOrigen) : null

    const rawDistritoDestino = payload.id_distrito_destino !== undefined
      ? payload.id_distrito_destino
      : (esAvisoDistrital ? payload.idsede_destino : null)
    const idDistritoDestino = Number(rawDistritoDestino) > 0 ? Number(rawDistritoDestino) : null

    const idUsuarioOrigen = Number(payload.id_usuario_origen) > 0 ? Number(payload.id_usuario_origen) : 1
    const idUsuarioDestino = Number(payload.id_usuario_destino ?? payload.idusuario_destino) > 0
      ? Number(payload.id_usuario_destino ?? payload.idusuario_destino)
      : null

    const estadoSolicitud = esSolicitud ? 'PENDIENTE' : 'INFORMATIVA'

    request.input('id_usuario_origen', sql.Int, idUsuarioOrigen)
    request.input('id_distrito_origen', sql.Int, idDistritoOrigen)
    request.input('id_usuario_destino', sql.Int, idUsuarioDestino)
    request.input('id_tipousuario_destino', sql.Int, idTipoDestino)
    request.input('id_distrito_destino', sql.Int, idDistritoDestino)
    request.input('titulo', sql.VarChar(120), String(payload.titulo || 'Notificación').slice(0, 120))
    request.input('mensaje', sql.VarChar(300), String(payload.mensaje || '').slice(0, 300))
    request.input('estado_solicitud', sql.VarChar(20), estadoSolicitud)

    await request.query(`
      INSERT INTO mensajes_notificaciones (
        id_usuario_origen, id_distrito_origen, id_usuario_destino, id_tipousuario_destino, id_distrito_destino,
        titulo, mensaje_base, estado_solicitud, leido, status, fecha_envio
      ) VALUES (
        @id_usuario_origen, @id_distrito_origen, @id_usuario_destino, @id_tipousuario_destino, @id_distrito_destino,
        @titulo, @mensaje, @estado_solicitud, 0, 1, GETDATE()
      )
    `)
  } catch (error) {
    console.error('[NOTIFICACIONES] Error al crear notificación:', error)
  }
}
