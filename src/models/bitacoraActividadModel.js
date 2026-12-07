// Modelo de Bitácora de Actividad (Inicios de Sesión y APIs consumidas) — SISEC 2027
import { getNewPool, sql } from '../config/db.js'
import { logger } from '../config/logger.js'

let lastMissingTableWarnAt = 0

/**
 * Obtiene fecha (YYYY-MM-DD) y hora (HH:mm:ss) en horario oficial de Ciudad de México.
 */
export const getFechaHoraCDMX = () => {
  const now = new Date()
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(now)

  const get = (type) => parts.find(p => p.type === type)?.value || '00'
  const hour = get('hour') === '24' ? '00' : get('hour')
  return {
    fecha: `${get('year')}-${get('month')}-${get('day')}`,
    hora: `${hour}:${get('minute')}:${get('second')}`
  }
}

/**
 * Extrae IP, dispositivo, sistema operativo y navegador del request HTTP.
 */
export const parseClientInfo = (req) => {
  const rawUa = String(req?.headers?.['user-agent'] || 'Desconocido')
  const secPlatform = String(req?.headers?.['sec-ch-ua-platform'] || '').replace(/"/g, '').trim()
  const secMobile = String(req?.headers?.['sec-ch-ua-mobile'] || '').trim()

  const forwarded = req?.headers?.['x-forwarded-for']
  const rawIp = (Array.isArray(forwarded) ? forwarded[0] : String(forwarded || '').split(',')[0].trim())
    || req?.ip
    || req?.socket?.remoteAddress
    || '127.0.0.1'
  const ip_address = String(rawIp).replace(/^::ffff:/, '').slice(0, 45)

  // 1. Sistema Operativo
  let sistema_operativo = 'Desconocido'
  if (/Windows NT 10\.0/i.test(rawUa)) {
    sistema_operativo = 'Windows 10/11'
  } else if (/Windows NT 6\.3/i.test(rawUa)) {
    sistema_operativo = 'Windows 8.1'
  } else if (/Windows NT 6\.2/i.test(rawUa)) {
    sistema_operativo = 'Windows 8'
  } else if (/Windows NT 6\.1/i.test(rawUa)) {
    sistema_operativo = 'Windows 7'
  } else if (/Windows/i.test(rawUa) || /^Windows$/i.test(secPlatform)) {
    sistema_operativo = 'Windows'
  } else if (/Android\s*([\d.]+)?/i.test(rawUa)) {
    const match = rawUa.match(/Android\s*([\d.]+)/i)
    sistema_operativo = match ? `Android ${match[1]}` : 'Android'
  } else if (/iPhone|iPod/i.test(rawUa)) {
    const match = rawUa.match(/OS\s([\d_]+)/i)
    sistema_operativo = match ? `iOS ${match[1].replace(/_/g, '.')}` : 'iOS'
  } else if (/iPad/i.test(rawUa)) {
    const match = rawUa.match(/OS\s([\d_]+)/i)
    sistema_operativo = match ? `iPadOS ${match[1].replace(/_/g, '.')}` : 'iPadOS'
  } else if (/Mac OS X|Macintosh/i.test(rawUa) || /^macOS$/i.test(secPlatform)) {
    const match = rawUa.match(/Mac OS X\s([\d_]+)/i)
    sistema_operativo = match ? `macOS ${match[1].replace(/_/g, '.')}` : 'macOS'
  } else if (/CrOS/i.test(rawUa) || /Chrome\s*OS/i.test(secPlatform)) {
    sistema_operativo = 'ChromeOS'
  } else if (/Linux/i.test(rawUa) || /^Linux$/i.test(secPlatform)) {
    sistema_operativo = 'Linux'
  } else if (secPlatform) {
    sistema_operativo = secPlatform
  }

  // 2. Dispositivo
  let dispositivo = 'Escritorio'
  if (/iPad/i.test(rawUa)) {
    dispositivo = 'Tablet (iPad)'
  } else if (/iPhone|iPod/i.test(rawUa)) {
    dispositivo = 'Móvil (iPhone)'
  } else if (/Android/i.test(rawUa) && /Mobile/i.test(rawUa)) {
    dispositivo = 'Móvil (Android)'
  } else if (/Android/i.test(rawUa)) {
    dispositivo = 'Tablet (Android)'
  } else if (/Tablet/i.test(rawUa)) {
    dispositivo = 'Tablet'
  } else if (/Mobile/i.test(rawUa) || secMobile === '?1') {
    dispositivo = 'Móvil'
  } else if (/Postman|Insomnia|curl|Apache-HttpClient|JMeter|node/i.test(rawUa)) {
    dispositivo = 'Cliente API'
  }

  // 3. Navegador
  let navegador = 'Otro'
  if (/Edg\//i.test(rawUa)) {
    navegador = 'Microsoft Edge'
  } else if (/OPR\/|Opera/i.test(rawUa)) {
    navegador = 'Opera'
  } else if (/Chrome\//i.test(rawUa) && !/Chromium/i.test(rawUa)) {
    navegador = 'Google Chrome'
  } else if (/Firefox\//i.test(rawUa)) {
    navegador = 'Mozilla Firefox'
  } else if (/Safari\//i.test(rawUa) && !/Chrome\//i.test(rawUa)) {
    navegador = 'Safari'
  } else if (/Postman|Insomnia|curl|Apache-HttpClient|JMeter/i.test(rawUa)) {
    navegador = 'Cliente API'
  }

  return {
    dispositivo: dispositivo.slice(0, 100),
    sistema_operativo: sistema_operativo.slice(0, 100),
    navegador: navegador.slice(0, 80),
    ip_address,
    user_agent: rawUa.slice(0, 300)
  }
}

/**
 * Resuelve el rol y etiqueta de distrito legibles a partir del usuario autenticado.
 */
export const resolveUserContext = (user = {}) => {
  const id_usuario = Number(user.id_usuario || user.idUsuario || 0)
  const permiso = Number(user.permiso || user.idpermiso || user.id_tipousuario || 1)
  const rawDistrito = Number(user.id_distrito ?? user.idsede ?? 0)

  let rol = 'DISTRITO'
  if (permiso === 3) rol = 'SUPERADMIN'
  else if (permiso === 2) rol = 'ADMINISTRADOR'

  const esDistrito = permiso === 1 && rawDistrito > 0
  const id_distrito = esDistrito ? rawDistrito : null
  const distrito = esDistrito ? `DD${String(rawDistrito).padStart(2, '0')}` : 'CENTRAL'
  const usuario = String(user.usuario || user.nombre || `user_${id_usuario}`).slice(0, 50)

  return { id_usuario, usuario, rol, permiso, id_distrito, distrito }
}

/**
 * Inserta un registro en sisec_2027_dev.dbo.bitacora_actividad de forma segura y no bloqueante.
 */
export const registrarBitacoraActividad = async ({
  req,
  user,
  tipo_evento = 'API',
  modulo = 'GENERAL',
  metodo_http = 'POST',
  api_consumida = '',
  accion_descripcion = '',
  estatus_http = 200
}) => {
  try {
    const ctx = resolveUserContext(user || req?.user)
    if (!ctx.id_usuario) return

    const { fecha, hora } = getFechaHoraCDMX()
    const client = parseClientInfo(req)
    const pool = await getNewPool()

    const request = pool.request()
    request.input('id_usuario', sql.Int, ctx.id_usuario)
    request.input('usuario', sql.VarChar(50), ctx.usuario)
    request.input('rol', sql.VarChar(30), ctx.rol)
    request.input('id_distrito', sql.Int, ctx.id_distrito)
    request.input('distrito', sql.VarChar(20), ctx.distrito)
    request.input('fecha', sql.Date, fecha)
    request.input('hora', sql.VarChar(8), hora)
    request.input('dispositivo', sql.VarChar(100), client.dispositivo)
    request.input('sistema_operativo', sql.VarChar(100), client.sistema_operativo)
    request.input('navegador', sql.VarChar(80), client.navegador)
    request.input('tipo_evento', sql.VarChar(30), String(tipo_evento).slice(0, 30))
    request.input('modulo', sql.VarChar(50), String(modulo).slice(0, 50))
    request.input('metodo_http', sql.VarChar(10), String(metodo_http).toUpperCase().slice(0, 10))
    request.input('api_consumida', sql.VarChar(255), String(api_consumida).slice(0, 255))
    request.input('accion_descripcion', sql.VarChar(250), String(accion_descripcion).slice(0, 250))
    request.input('estatus_http', sql.Int, Number(estatus_http) || null)
    request.input('ip_address', sql.VarChar(45), client.ip_address)
    request.input('user_agent', sql.VarChar(300), client.user_agent)

    await request.query(`
      INSERT INTO bitacora_actividad (
        id_usuario, usuario, rol, id_distrito, distrito,
        fecha, hora, dispositivo, sistema_operativo, navegador,
        tipo_evento, modulo, metodo_http, api_consumida, accion_descripcion,
        estatus_http, ip_address, user_agent, fecha_alta
      )
      VALUES (
        @id_usuario, @usuario, @rol, @id_distrito, @distrito,
        @fecha, @hora, @dispositivo, @sistema_operativo, @navegador,
        @tipo_evento, @modulo, @metodo_http, @api_consumida, @accion_descripcion,
        @estatus_http, @ip_address, @user_agent, GETDATE()
      )
    `)
  } catch (error) {
    // Si la tabla aún no se ha creado en BD, avisar solo una vez cada 5 minutos sin romper la petición
    const now = Date.now()
    if (error?.number === 208) {
      if (now - lastMissingTableWarnAt > 5 * 60 * 1000) {
        lastMissingTableWarnAt = now
        logger.warn('[BITACORA_ACTIVIDAD] La tabla dbo.bitacora_actividad aún no existe en BD. Ejecuta backend/sql/create_bitacora_actividad.sql para activarla.')
      }
      return
    }
    logger.warn(`[BITACORA_ACTIVIDAD] Error registrando evento: ${error.message}`)
  }
}
