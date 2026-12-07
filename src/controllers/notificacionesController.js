import { getNotificaciones, marcarComoLeida, marcarTodasComoLeidas, getSolicitudesPendientes } from '../models/notificacionModel.js'

export const listNotificaciones = async (req, res, next) => {
  try {
    const idpermiso = Number(req.user.permiso || req.user.idpermiso || req.user.id_tipousuario || 1)
    const idusuario = Number(req.user.idusuario || req.user.id_usuario || 0)
    const idsede = Number(req.user.idsede || req.user.id_distrito || 0)
    const data = await getNotificaciones(idsede, idusuario, idpermiso)
    return res.json({ success: true, data })
  } catch (error) {
    return next(error)
  }
}

export const leerNotificacion = async (req, res, next) => {
  try {
    const idusuario = Number(req.user.idusuario || req.user.id_usuario || 0)
    const idsede = Number(req.user.idsede || req.user.id_distrito || 0)
    await marcarComoLeida(Number(req.params.id), idsede, idusuario)
    return res.json({ success: true })
  } catch (error) {
    return next(error)
  }
}

export const leerTodasNotificaciones = async (req, res, next) => {
  try {
    const idpermiso = Number(req.user.permiso || req.user.idpermiso || req.user.id_tipousuario || 1)
    const idusuario = Number(req.user.idusuario || req.user.id_usuario || 0)
    const idsede = Number(req.user.idsede || req.user.id_distrito || 0)
    await marcarTodasComoLeidas(idsede, idusuario, idpermiso)
    return res.json({ success: true })
  } catch (error) {
    return next(error)
  }
}

export const listSolicitudesPendientes = async (req, res, next) => {
  try {
    const data = await getSolicitudesPendientes()
    return res.json({ success: true, data })
  } catch (error) {
    return next(error)
  }
}
