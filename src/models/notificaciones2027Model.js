// Modelo de Notificaciones y Mensajes Predeterminados 2027
import { getNewPool, getPool, sql } from '../config/db.js'

// Mensajes predeterminados base iniciales
export const MENSAJES_PREDETERMINADOS_BASE = [
  {
    id_mensaje_predeterminado: 1,
    codigo: 'SOL_LIBERACION_EXTEMPORANEA',
    titulo: 'Solicitud de liberación extemporánea de actividad',
    cuerpo_mensaje: 'Por medio de la presente, se solicita la liberación para captura extemporánea de la acción educativa programada debido a causas de fuerza mayor.',
    tipo_flujo: 'DISTRITO_A_ADMIN',
    categoria: 'Liberación',
    requiere_id_accion: 1,
    permite_comentario_adicional: 1
  },
  {
    id_mensaje_predeterminado: 2,
    codigo: 'NOTIF_ACCION_FINALIZADA',
    titulo: 'Acción educativa concluida con evidencias completas',
    cuerpo_mensaje: 'Se hace de su conocimiento que la acción educativa ha sido debidamente capturada con sus formatos oficiales, fotografía y encuestas de satisfacción.',
    tipo_flujo: 'DISTRITO_A_ADMIN',
    categoria: 'Finalización',
    requiere_id_accion: 1,
    permite_comentario_adicional: 1
  },
  {
    id_mensaje_predeterminado: 3,
    codigo: 'AVISO_RECORDATORIO_CAPTURA',
    titulo: 'Recordatorio urgente de captura de actividad programada',
    cuerpo_mensaje: 'Estimado Distrito: Le recordamos que la acción educativa se encuentra en estado Sin Capturar y el plazo reglamentario está próximo a vencer.',
    tipo_flujo: 'ADMIN_A_DISTRITO',
    categoria: 'Aviso',
    requiere_id_accion: 1,
    permite_comentario_adicional: 1
  },
  {
    id_mensaje_predeterminado: 4,
    codigo: 'SOL_PRORROGA_GLOBAL',
    titulo: 'Solicitud de prórroga extraordinaria de sistema',
    cuerpo_mensaje: 'Se solicita al Superadministrador la autorización de una ampliación en la ventana de captura para atender incidencias distritales.',
    tipo_flujo: 'ADMIN_A_SUPERADMIN',
    categoria: 'Prórroga',
    requiere_id_accion: 0,
    permite_comentario_adicional: 1
  }
]

export const listMensajesPredeterminados = async (tipo_flujo, incluirInactivos = false) => {
  const pool = await getNewPool()
  const checkTable = await pool.request().query(`
    SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'cat_mensajes_predeterminados'
  `)

  if (checkTable.recordset.length > 0) {
    const request = pool.request()
    let query = incluirInactivos
      ? `SELECT * FROM cat_mensajes_predeterminados WHERE 1=1`
      : `SELECT * FROM cat_mensajes_predeterminados WHERE status = 1`
    if (tipo_flujo) {
      request.input('flujo', sql.VarChar(30), tipo_flujo)
      query += ` AND tipo_flujo = @flujo`
    }
    query += ` ORDER BY status DESC, id_mensaje_predeterminado ASC`
    const result = await request.query(query)
    return result.recordset
  }

  // Fallback a catálogo base
  if (tipo_flujo) {
    return MENSAJES_PREDETERMINADOS_BASE.filter(m => m.tipo_flujo === tipo_flujo)
  }
  return MENSAJES_PREDETERMINADOS_BASE
}

export const createMensajePredeterminado = async (payload) => {
  const pool = await getNewPool()
  const request = pool.request()
  request.input('codigo', sql.VarChar(40), payload.codigo)
  request.input('titulo', sql.VarChar(100), payload.titulo)
  request.input('cuerpo_mensaje', sql.VarChar(300), payload.cuerpo_mensaje)
  request.input('tipo_flujo', sql.VarChar(30), payload.tipo_flujo)
  request.input('categoria', sql.VarChar(50), payload.categoria || 'General')
  request.input('requiere_id_accion', sql.Bit, payload.requiere_id_accion ? 1 : 0)
  request.input('permite_comentario_adicional', sql.Bit, payload.permite_comentario_adicional ? 1 : 0)
  request.input('creado_por', sql.Int, payload.creado_por || null)

  const result = await request.query(`
    INSERT INTO cat_mensajes_predeterminados (
      codigo, titulo, cuerpo_mensaje, tipo_flujo, categoria,
      requiere_id_accion, permite_comentario_adicional, creado_por, status, fecha_alta
    )
    OUTPUT INSERTED.id_mensaje_predeterminado
    VALUES (
      @codigo, @titulo, @cuerpo_mensaje, @tipo_flujo, @categoria,
      @requiere_id_accion, @permite_comentario_adicional, @creado_por, 1, GETDATE()
    )
  `)

  return result.recordset[0]?.id_mensaje_predeterminado
}

export const updateMensajePredeterminado = async (id, payload) => {
  const pool = await getNewPool()
  const request = pool.request()
  request.input('id', sql.Int, Number(id))
  request.input('codigo', sql.VarChar(40), String(payload.codigo || '').trim().toUpperCase().slice(0, 40))
  request.input('titulo', sql.VarChar(100), String(payload.titulo || '').trim().slice(0, 100))
  request.input('cuerpo_mensaje', sql.VarChar(300), String(payload.cuerpo_mensaje || '').trim().slice(0, 300))
  request.input('tipo_flujo', sql.VarChar(30), String(payload.tipo_flujo || '').trim().slice(0, 30))
  request.input('categoria', sql.VarChar(50), String(payload.categoria || 'General').trim().slice(0, 50))
  request.input('requiere_id_accion', sql.Bit, payload.requiere_id_accion ? 1 : 0)
  request.input('permite_comentario_adicional', sql.Bit, payload.permite_comentario_adicional ? 1 : 0)

  const result = await request.query(`
    UPDATE cat_mensajes_predeterminados
    SET
      codigo = @codigo,
      titulo = @titulo,
      cuerpo_mensaje = @cuerpo_mensaje,
      tipo_flujo = @tipo_flujo,
      categoria = @categoria,
      requiere_id_accion = @requiere_id_accion,
      permite_comentario_adicional = @permite_comentario_adicional
    WHERE id_mensaje_predeterminado = @id
  `)

  return (result.rowsAffected?.[0] || 0) > 0
}

export const toggleMensajePredeterminadoStatus = async (id, status) => {
  const pool = await getNewPool()
  const request = pool.request()
  request.input('id', sql.Int, Number(id))
  request.input('status', sql.Bit, status ? 1 : 0)

  const result = await request.query(`
    UPDATE cat_mensajes_predeterminados
    SET status = @status
    WHERE id_mensaje_predeterminado = @id
  `)

  return (result.rowsAffected?.[0] || 0) > 0
}

export const deleteMensajePredeterminado = async (id) => {
  const pool = await getNewPool()
  const request = pool.request()
  request.input('id', sql.Int, Number(id))

  // Desvincular notificaciones históricas para preservar historial sin conflicto de llave foránea
  const result = await request.query(`
    UPDATE mensajes_notificaciones
    SET id_mensaje_predeterminado = NULL
    WHERE id_mensaje_predeterminado = @id;

    DELETE FROM cat_mensajes_predeterminados
    WHERE id_mensaje_predeterminado = @id;
  `)

  return (result.rowsAffected?.[1] || result.rowsAffected?.[0] || 0) > 0
}

export const enviarNotificacion2027 = async (payload) => {
  const pool = await getNewPool()
  const checkTable = await pool.request().query(`
    SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'mensajes_notificaciones'
  `)

  if (checkTable.recordset.length > 0) {
    const request = pool.request()
    const idDistritoOrigen = Number(payload.id_distrito_origen) > 0 ? Number(payload.id_distrito_origen) : null
    const idDistritoDestino = Number(payload.id_distrito_destino) > 0 ? Number(payload.id_distrito_destino) : null
    const idUsuarioDestino = Number(payload.id_usuario_destino) > 0 ? Number(payload.id_usuario_destino) : null
    const idTipoDestino = Number(payload.id_tipousuario_destino) > 0 ? Number(payload.id_tipousuario_destino) : null
    const estado = String(payload.estado_solicitud || 'PENDIENTE').slice(0, 20)

    request.input('id_predeterminado', sql.Int, payload.id_mensaje_predeterminado || null)
    request.input('id_usuario_origen', sql.Int, Number(payload.id_usuario_origen) || 1)
    request.input('id_distrito_origen', sql.Int, idDistritoOrigen)
    request.input('id_usuario_destino', sql.Int, idUsuarioDestino)
    request.input('id_tipousuario_destino', sql.Int, idTipoDestino)
    request.input('id_distrito_destino', sql.Int, idDistritoDestino)
    request.input('id_acciones_educativas', sql.Int, payload.id_acciones_educativas || null)
    request.input('titulo', sql.VarChar(120), String(payload.titulo || 'Notificación').slice(0, 120))
    request.input('mensaje_base', sql.VarChar(300), String(payload.mensaje_base || '').slice(0, 300))
    request.input('comentario_adicional', sql.VarChar(100), String(payload.comentario_adicional || '').slice(0, 100))
    request.input('estado_solicitud', sql.VarChar(20), estado)

    const result = await request.query(`
      INSERT INTO mensajes_notificaciones (
        id_mensaje_predeterminado, id_usuario_origen, id_distrito_origen,
        id_usuario_destino, id_tipousuario_destino, id_distrito_destino,
        id_acciones_educativas, titulo, mensaje_base, comentario_adicional,
        estado_solicitud, leido, status, fecha_envio
      )
      OUTPUT INSERTED.id_mensaje
      VALUES (
        @id_predeterminado, @id_usuario_origen, @id_distrito_origen,
        @id_usuario_destino, @id_tipousuario_destino, @id_distrito_destino,
        @id_acciones_educativas, @titulo, @mensaje_base, @comentario_adicional,
        @estado_solicitud, 0, 1, GETDATE()
      )
    `)

    return result.recordset[0]?.id_mensaje
  }

  return Date.now()
}

export const listNotificaciones2027 = async (filtros = {}) => {
  const pool = await getNewPool()
  const checkTable = await pool.request().query(`
    SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'mensajes_notificaciones'
  `)

  if (checkTable.recordset.length > 0) {
    const request = pool.request()
    let query = `
      SELECT 
        mn.id_mensaje,
        mn.id_mensaje_predeterminado,
        mn.id_usuario_origen,
        mn.id_distrito_origen,
        mn.id_usuario_destino,
        mn.id_tipousuario_destino,
        mn.id_distrito_destino,
        mn.id_acciones_educativas,
        mn.titulo,
        mn.mensaje_base,
        mn.comentario_adicional,
        mn.estado_solicitud,
        mn.respuesta_admin,
        mn.atendido_por,
        mn.leido,
        mn.status,
        CONVERT(VARCHAR(19), mn.fecha_envio, 120) AS fecha_envio,
        CONVERT(VARCHAR(19), mn.fecha_lectura, 120) AS fecha_lectura,
        CONVERT(VARCHAR(19), mn.fecha_atencion, 120) AS fecha_atencion,
        u_orig.usuario AS usuario_origen,
        u_orig.nombre_completo AS nombre_origen,
        u_dest.usuario AS usuario_destino,
        u_dest.nombre_completo AS nombre_destino,
        u_aten.usuario AS usuario_atendido,
        u_aten.nombre_completo AS nombre_atendido,
        ae.folio_accion_educativa,
        ae.nombre_institucion
      FROM mensajes_notificaciones mn
      LEFT JOIN usuarios u_orig ON mn.id_usuario_origen = u_orig.id_usuario
      LEFT JOIN usuarios u_dest ON mn.id_usuario_destino = u_dest.id_usuario
      LEFT JOIN usuarios u_aten ON mn.atendido_por = u_aten.id_usuario
      LEFT JOIN acciones_educativas ae ON mn.id_acciones_educativas = ae.id_acciones_educativas
      WHERE mn.status = 1
    `

    const userRol = Number(filtros.id_tipousuario || 1)
    const idDistrito = Number(filtros.id_distrito || 0)
    const idUsuario = Number(filtros.id_usuario || 0)

    request.input('id_usuario', sql.Int, idUsuario)

    if (userRol === 1) {
      // Operador Distrital:
      // SOLO recibe notificaciones enviadas por Administración Central hacia su usuario/distrito
      // NUNCA ve sus propias solicitudes salientes dirigidas al Admin
      request.input('id_distrito', sql.Int, idDistrito)
      query += ` AND (mn.id_usuario_origen IS NULL OR mn.id_usuario_origen <> @id_usuario)
        AND (mn.id_distrito_origen IS NULL OR mn.id_distrito_origen <> @id_distrito)
        AND (mn.id_tipousuario_destino IS NULL OR mn.id_tipousuario_destino = 1)
        AND (
          mn.id_usuario_destino = @id_usuario
          OR (@id_distrito > 0 AND mn.id_distrito_destino = @id_distrito)
          OR (mn.id_tipousuario_destino = 1 AND (mn.id_distrito_destino IS NULL OR mn.id_distrito_destino = 0))
        )`
    } else if (userRol === 2) {
      // Administrador Central:
      // SOLO recibe notificaciones dirigidas al Administrador (o directamente a su usuario),
      // excluyendo sus propios mensajes salientes y los avisos masivos a distritos
      query += ` AND (mn.id_usuario_origen IS NULL OR mn.id_usuario_origen <> @id_usuario)
        AND (mn.id_tipousuario_destino = 2 OR mn.id_usuario_destino = @id_usuario)
        AND ISNULL(mn.id_tipousuario_destino, 0) <> 1`
      if (filtros.id_distrito) {
        request.input('distrito', sql.Int, Number(filtros.id_distrito))
        query += ` AND (mn.id_distrito_origen = @distrito OR mn.id_distrito_destino = @distrito)`
      }
    } else {
      // Superadministrador:
      // Recibe solicitudes dirigidas a Admin / Superadmin, excluyendo sus propios envíos y avisos a distritos
      query += ` AND (mn.id_usuario_origen IS NULL OR mn.id_usuario_origen <> @id_usuario)
        AND (mn.id_tipousuario_destino IN (2, 3) OR mn.id_usuario_destino = @id_usuario)
        AND ISNULL(mn.id_tipousuario_destino, 0) <> 1`
      if (filtros.id_distrito) {
        request.input('distrito', sql.Int, Number(filtros.id_distrito))
        query += ` AND (mn.id_distrito_origen = @distrito OR mn.id_distrito_destino = @distrito)`
      }
    }

    if (filtros.estado) {
      request.input('estado', sql.VarChar(20), filtros.estado)
      query += ` AND mn.estado_solicitud = @estado`
    }

    if (filtros.leido !== undefined && filtros.leido !== null && filtros.leido !== '') {
      request.input('leido', sql.Bit, filtros.leido ? 1 : 0)
      query += ` AND mn.leido = @leido`
    }

    query += ` ORDER BY mn.fecha_envio DESC`
    const result = await request.query(query)
    return result.recordset
  }

  return []
}

export const marcarNotificacionLeida2027 = async (id_mensaje) => {
  const pool = await getNewPool()
  const request = pool.request()
  request.input('id', sql.Int, id_mensaje)
  await request.query(`
    UPDATE mensajes_notificaciones
    SET leido = 1,
        fecha_lectura = COALESCE(fecha_lectura, GETDATE())
    WHERE id_mensaje = @id
  `)
  return true
}

export const marcarTodasNotificacionesLeidas2027 = async ({ id_usuario, id_distrito, id_tipousuario }) => {
  const pool = await getNewPool()
  const request = pool.request()
  const rol = Number(id_tipousuario || 1)
  const idUser = Number(id_usuario) || 0
  const idDist = Number(id_distrito) || 0

  request.input('id_usuario', sql.Int, idUser)
  request.input('id_distrito', sql.Int, idDist)

  if (rol === 1) {
    await request.query(`
      UPDATE mensajes_notificaciones
      SET leido = 1, fecha_lectura = COALESCE(fecha_lectura, GETDATE())
      WHERE leido = 0
        AND status = 1
        AND (id_usuario_origen IS NULL OR id_usuario_origen <> @id_usuario)
        AND (id_distrito_origen IS NULL OR id_distrito_origen <> @id_distrito)
        AND (id_tipousuario_destino IS NULL OR id_tipousuario_destino = 1)
        AND (
          id_usuario_destino = @id_usuario
          OR (@id_distrito > 0 AND id_distrito_destino = @id_distrito)
          OR (id_tipousuario_destino = 1 AND (id_distrito_destino IS NULL OR id_distrito_destino = 0))
        )
    `)
  } else if (rol === 2) {
    await request.query(`
      UPDATE mensajes_notificaciones
      SET leido = 1, fecha_lectura = COALESCE(fecha_lectura, GETDATE())
      WHERE leido = 0
        AND status = 1
        AND (id_usuario_origen IS NULL OR id_usuario_origen <> @id_usuario)
        AND (id_tipousuario_destino = 2 OR id_usuario_destino = @id_usuario)
        AND ISNULL(id_tipousuario_destino, 0) <> 1
    `)
  } else {
    await request.query(`
      UPDATE mensajes_notificaciones
      SET leido = 1, fecha_lectura = COALESCE(fecha_lectura, GETDATE())
      WHERE leido = 0
        AND status = 1
        AND (id_usuario_origen IS NULL OR id_usuario_origen <> @id_usuario)
        AND (id_tipousuario_destino IN (2, 3) OR id_usuario_destino = @id_usuario)
        AND ISNULL(id_tipousuario_destino, 0) <> 1
    `)
  }
  return true
}

export const atenderNotificacion2027 = async (id_mensaje, estado_solicitud, respuesta_admin, id_admin) => {
  const pool = await getNewPool()

  // Obtener datos de la solicitud original para notificar de vuelta al distrito solicitante
  const origRes = await pool.request()
    .input('id', sql.Int, Number(id_mensaje))
    .query(`
      SELECT id_usuario_origen, id_distrito_origen, id_acciones_educativas, titulo
      FROM mensajes_notificaciones
      WHERE id_mensaje = @id
    `)
  const orig = origRes.recordset[0] || null

  const estado = String(estado_solicitud || 'ATENDIDA').slice(0, 20)
  const respuestaTexto = String(respuesta_admin || '').trim().slice(0, 250)

  const request = pool.request()
  request.input('id', sql.Int, Number(id_mensaje))
  request.input('estado', sql.VarChar(20), estado)
  request.input('respuesta', sql.VarChar(250), respuestaTexto)
  request.input('atendido_por', sql.Int, Number(id_admin) || 1)

  await request.query(`
    UPDATE mensajes_notificaciones
    SET 
      estado_solicitud = @estado,
      respuesta_admin = @respuesta,
      atendido_por = @atendido_por,
      fecha_atencion = GETDATE(),
      leido = 1,
      fecha_lectura = COALESCE(fecha_lectura, GETDATE())
    WHERE id_mensaje = @id
  `)

  // Enviar notificación de respuesta del Admin al Distrito solicitante
  let respuestaNotifId = null
  if (orig && (orig.id_distrito_origen || (orig.id_usuario_origen && Number(orig.id_usuario_origen) !== Number(id_admin)))) {
    const esAprobada = estado === 'ATENDIDA'
    const tituloResp = `${esAprobada ? 'Solicitud Autorizada' : 'Solicitud Rechazada'}: ${orig.titulo || 'Resolución administrativa'}`.slice(0, 120)
    const mensajeResp = (respuestaTexto || (esAprobada
      ? 'Su solicitud ha sido autorizada por la Administración Central.'
      : 'Su solicitud no fue autorizada por la Administración Central.')).slice(0, 300)

    const respReq = pool.request()
    respReq.input('id_usuario_origen', sql.Int, Number(id_admin) || 1)
    respReq.input('id_usuario_destino', sql.Int, orig.id_usuario_origen || null)
    respReq.input('id_distrito_destino', sql.Int, orig.id_distrito_origen || null)
    respReq.input('id_tipousuario_destino', sql.Int, orig.id_distrito_origen ? 1 : 2)
    respReq.input('id_acciones_educativas', sql.Int, orig.id_acciones_educativas || null)
    respReq.input('titulo', sql.VarChar(120), tituloResp)
    respReq.input('mensaje_base', sql.VarChar(300), mensajeResp)
    respReq.input('estado_solicitud', sql.VarChar(20), estado)

    const ins = await respReq.query(`
      INSERT INTO mensajes_notificaciones (
        id_usuario_origen, id_distrito_origen, id_usuario_destino,
        id_tipousuario_destino, id_distrito_destino, id_acciones_educativas,
        titulo, mensaje_base, estado_solicitud, leido, status, fecha_envio
      )
      OUTPUT INSERTED.id_mensaje
      VALUES (
        @id_usuario_origen, NULL, @id_usuario_destino,
        @id_tipousuario_destino, @id_distrito_destino, @id_acciones_educativas,
        @titulo, @mensaje_base, @estado_solicitud, 0, 1, GETDATE()
      )
    `)
    respuestaNotifId = ins.recordset[0]?.id_mensaje || null
  }

  return {
    id_mensaje_respuesta: respuestaNotifId,
    id_usuario_destino: orig?.id_usuario_origen || null,
    id_distrito_destino: orig?.id_distrito_origen || null,
    titulo_original: orig?.titulo || ''
  }
}
