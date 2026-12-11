// Middleware de Bitácora de Actividad — Registra mutaciones y reportes (excluyendo GET)
import { registrarBitacoraActividad } from '../models/bitacoraActividadModel.js'

/**
 * Normaliza la ruta removiendo prefijos como /sisec_2026/api o /api y query strings.
 */
const getCleanApiPath = (req) => {
  const rawUrl = String(req.originalUrl || req.url || '').split('?')[0]
  return rawUrl
    .replace(/^\/sisec_2026\/api/i, '')
    .replace(/^\/api/i, '')
}

/**
 * Clasifica la ruta consumida en (modulo, accion_descripcion) y determina si debe
 * registrarse según el rol del usuario:
 *  - Distrito (permiso 1): Programación, Captura, Reportes, Envío de Mensajes y Ediciones.
 *  - Admin / Superadmin (permiso >= 2): Lo anterior + TODAS las APIs de Administración (sin GET).
 */
const clasificarEventoApi = (method, subPath, permiso, body = {}) => {
  const m = method.toUpperCase()
  const p = subPath.toLowerCase()

  // Excluir auth (login se registra directamente en authController) y lecturas de notificaciones
  if (p.startsWith('/auth')) return null
  if (/^\/notificaciones(-2027)?\/(leer-todas|\d+\/leer)$/.test(p)) return null

  // 1. PROGRAMACIÓN Y EDICIONES
  if (p.startsWith('/programacion-2027') || p.startsWith('/programacion') || p.startsWith('/actividades')) {
    let desc = 'Operación en programación'
    if (p.includes('/reprogramar')) desc = 'Reprogramación / edición de acción educativa'
    else if (p.includes('/cancelar')) desc = 'Cancelación de acción educativa'
    else if (m === 'POST') desc = 'Registro de nueva programación de acción educativa'
    else if (m === 'PUT' || m === 'PATCH') desc = 'Edición de programación / actividad'
    else if (m === 'DELETE') desc = 'Eliminación de programación / actividad'
    return { modulo: 'PROGRAMACION', accion_descripcion: desc }
  }

  // 2. CAPTURA, EVIDENCIAS Y ENCUESTAS
  if (p.startsWith('/captura-2027') || p.startsWith('/encuestas') || p.startsWith('/uploads')) {
    let desc = 'Operación en captura'
    if (p.includes('/guardar')) desc = 'Guardado / edición de captura y evidencias'
    else if (p.includes('/finalizar')) desc = 'Finalización de acción educativa y carga de encuestas PDF'
    else if (p.includes('/actualizar')) desc = 'Actualización de acción educativa finalizada'
    else if (p.includes('/encuestas')) desc = 'Registro de encuesta de satisfacción'
    else if (p.startsWith('/uploads')) desc = 'Carga / edición de archivo de evidencia'
    else if (m === 'PUT' || m === 'PATCH') desc = 'Edición en módulo de captura'
    return { modulo: 'CAPTURA', accion_descripcion: desc }
  }

  // 3. REPORTES (preview y generación Excel son POST)
  if (p.startsWith('/reportes')) {
    const tipo = body?.tipo ? ` (${body.tipo})` : ''
    const desc = p.includes('/generar')
      ? `Descarga de reporte Excel${tipo}`
      : p.includes('/preview')
        ? `Consulta de vista previa de reporte${tipo}`
        : `Consumo de API de reportes${tipo}`
    return { modulo: 'REPORTES', accion_descripcion: desc }
  }

  // 4. MENSAJES Y NOTIFICACIONES (envío, atención y catálogo de plantillas)
  if (p.startsWith('/notificaciones-2027') || p.startsWith('/notificaciones')) {
    if (p.includes('/mensajes-predeterminados')) {
      if (permiso < 2) return null
      let desc = 'Gestión de mensajes predeterminados'
      if (m === 'POST') desc = 'Creación de mensaje predeterminado'
      else if (m === 'PUT') desc = 'Edición de mensaje predeterminado'
      else if (m === 'PATCH') desc = 'Activación / desactivación de mensaje predeterminado'
      else if (m === 'DELETE') desc = 'Eliminación de mensaje predeterminado'
      return { modulo: 'ADMINISTRACION', accion_descripcion: desc }
    }
    if (p.includes('/enviar')) {
      return { modulo: 'MENSAJES', accion_descripcion: 'Envío de mensaje / notificación institucional' }
    }
    if (p.includes('/atender')) {
      return { modulo: 'MENSAJES', accion_descripcion: 'Atención / respuesta a notificación o solicitud' }
    }
    return { modulo: 'MENSAJES', accion_descripcion: `Acción en mensajes (${m})` }
  }

  // 5. SOLICITUDES DE DISTRITO QUE VIVEN BAJO /admin (solicitud de apertura o cambio de archivo)
  if (p === '/admin/restricciones/solicitar') {
    return { modulo: 'MENSAJES', accion_descripcion: 'Solicitud de apertura extemporánea de fechas' }
  }
  if (p === '/admin/archivos/solicitar') {
    return { modulo: 'MENSAJES', accion_descripcion: 'Solicitud de reemplazo de archivo' }
  }

  // 6. ADMINISTRACIÓN (solo Admin y Superadmin: todo lo no-GET)
  if (permiso >= 2) {
    if (p.startsWith('/admin') || p.startsWith('/cursos') || p.startsWith('/formatos')) {
      let desc = `Operación administrativa (${m} ${subPath})`
      if (p.includes('/usuarios')) {
        if (p.includes('/desconectar')) desc = 'Desconexión forzada de sesión de usuario'
        else if (m === 'POST') desc = 'Creación de cuenta de usuario'
        else if (m === 'PUT' || m === 'PATCH') desc = 'Edición de cuenta de usuario'
        else if (m === 'DELETE') desc = 'Eliminación / baja de cuenta de usuario'
      } else if (p.includes('/restricciones')) {
        if (m === 'POST') desc = 'Habilitación de fechas / restricción de acceso'
        else if (m === 'PUT' || m === 'PATCH') desc = 'Edición de habilitación de fechas'
        else if (m === 'DELETE') desc = 'Eliminación de regla de fechas'
      } else if (p.includes('/sistema-cierre')) {
        desc = 'Configuración de cierre y apertura programada del sistema'
      } else if (p.includes('/manual-config')) {
        desc = 'Actualización de configuración del manual de usuario'
      } else if (p.includes('/alerta-login-config')) {
        desc = 'Actualización de alerta de inicio de sesión'
      } else if (p.includes('/ultima-actualizacion-config')) {
        desc = 'Actualización de etiqueta de versión del sistema'
      } else if (p.includes('/archivos')) {
        if (p.includes('/replace')) desc = 'Reemplazo de archivo en explorador de archivos'
        else if (m === 'DELETE') desc = 'Eliminación de archivo en explorador de archivos'
      } else if (p.includes('/formatos')) {
        if (p.includes('/toggle-categoria')) desc = 'Activación / desactivación de categoría de formatos'
        else if (p.includes('/toggle-formato')) desc = 'Activación / desactivación de formato oficial'
        else if (m === 'POST') desc = 'Carga / actualización de formato oficial'
        else if (m === 'DELETE') desc = 'Eliminación de formato oficial'
      } else if (p.includes('/cursos') || p.includes('/vertientes')) {
        if (p.includes('/color')) desc = 'Edición de color en catálogo de acciones / vertientes'
        else if (m === 'POST') desc = 'Alta en catálogo de acciones educativas'
        else desc = 'Edición en catálogo de acciones educativas'
      } else if (p.includes('/permisos')) {
        desc = 'Actualización de permisos granulares de usuario'
      } else if (p.includes('/telegram')) {
        desc = p.includes('/test') ? 'Envío de mensaje de prueba Bot Telegram' : 'Edición de configuración Bot Telegram'
      } else if (p.includes('/metas')) {
        desc = m === 'POST' ? 'Registro de meta anual institucional' : 'Edición de meta anual institucional'
      } else if (p.includes('/recordatorios')) {
        desc = p.includes('/disparar') ? 'Disparo manual de recordatorio distrital' : 'Configuración de recordatorio distrital'
      }
      return { modulo: 'ADMINISTRACION', accion_descripcion: desc }
    }
  }

  return null
}

/**
 * Middleware Express para registrar consumo de APIs en bitacora_actividad.
 */
export const bitacoraMiddleware = (req, res, next) => {
  const method = (req.method || '').toUpperCase()

  // Regla estricta: nunca registrar peticiones GET, HEAD ni OPTIONS
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next()
  }

  res.on('finish', () => {
    // Solo registrar si hubo un usuario autenticado
    if (!req.user) return

    const permiso = Number(req.user.permiso || req.user.idpermiso || req.user.id_tipousuario || 1)
    const subPath = getCleanApiPath(req)
    const clasificacion = clasificarEventoApi(method, subPath, permiso, req.body)

    if (!clasificacion) return

    const apiConsumida = `/api${subPath.startsWith('/') ? subPath : `/${subPath}`}`

    // Registro asíncrono no bloqueante
    registrarBitacoraActividad({
      req,
      user: req.user,
      tipo_evento: 'API',
      modulo: clasificacion.modulo,
      metodo_http: method,
      api_consumida: apiConsumida,
      accion_descripcion: clasificacion.accion_descripcion,
      estatus_http: res.statusCode
    }).catch(() => {})
  })

  return next()
}
