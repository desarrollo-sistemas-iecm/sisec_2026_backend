// Rutas de Notificaciones y Mensajes Predeterminados 2027
import { Router } from 'express'
import { auth, isSuperAdmin } from '../middlewares/auth.js'
import {
  getMensajesPredeterminadosEndpoint,
  postMensajePredeterminadoEndpoint,
  putMensajePredeterminadoEndpoint,
  patchToggleMensajePredeterminadoEndpoint,
  deleteMensajePredeterminadoEndpoint,
  postEnviarNotificacionEndpoint,
  getNotificacionesEndpoint,
  postAtenderNotificacionEndpoint,
  patchMarcarLeidaEndpoint,
  patchMarcarTodasLeidasEndpoint
} from '../controllers/notificaciones2027Controller.js'

const router = Router()

router.get('/mensajes-predeterminados', auth, getMensajesPredeterminadosEndpoint)
router.post('/mensajes-predeterminados', auth, isSuperAdmin, postMensajePredeterminadoEndpoint)
router.put('/mensajes-predeterminados/:id', auth, isSuperAdmin, putMensajePredeterminadoEndpoint)
router.patch('/mensajes-predeterminados/:id/status', auth, isSuperAdmin, patchToggleMensajePredeterminadoEndpoint)
router.delete('/mensajes-predeterminados/:id', auth, isSuperAdmin, deleteMensajePredeterminadoEndpoint)
router.post('/enviar', auth, postEnviarNotificacionEndpoint)
router.get('/', auth, getNotificacionesEndpoint)
router.get('/bandeja', auth, getNotificacionesEndpoint)
router.patch('/leer-todas', auth, patchMarcarTodasLeidasEndpoint)
router.patch('/:id/leer', auth, patchMarcarLeidaEndpoint)
router.put('/:id/atender', auth, postAtenderNotificacionEndpoint)

export default router
