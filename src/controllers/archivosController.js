import fs from 'fs/promises'
import fsSync from 'fs'
import path from 'path'
import os from 'os'
import { fileURLToPath } from 'url'
import { env } from '../config/env.js'
import { crearNotificacion } from '../models/notificacionModel.js'
import { getNewPool, getPool, sql } from '../config/db.js'
import { zipFolder } from '../utils/zipUtil.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// Directorio raíz oficial del explorador: fijado estrictamente en la carpeta '2027'
const getBase2027Dir = async () => {
  let dir2027 = path.resolve(__dirname, '../../uploads/2027')
  if (!fsSync.existsSync(dir2027)) {
    const cwd2027 = path.resolve(process.cwd(), env.uploadPath, '2027')
    if (fsSync.existsSync(cwd2027)) dir2027 = cwd2027
  }
  try {
    await fs.mkdir(dir2027, { recursive: true })
  } catch (e) {
    // Si ya existe continúa
  }
  return dir2027
}

// Limpiar prefijo '2027' para evitar duplicidad de ruta
const sanitizePath = (p = '') => {
  return String(p || '')
    .replace(/^[\\\/]*2027([\\\/]|$)/i, '')
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
}

// Registro en bitácora de archivos de seguridad 2027 (alineado al esquema real dbo.bitacora_archivos)
const registrarBitacoraArchivo = async ({
  id_usuario,
  id_distrito = null,
  id_acciones_educativas = null,
  tipo_archivo = 'DOCUMENTO',
  accion,
  ruta_archivo,
  nombre_archivo,
  motivo,
  confirmacion_seguridad = null,
  ip_address = '127.0.0.1',
  user_agent = ''
}) => {
  try {
    const pool = await getNewPool()
    const checkTable = await pool.request().query(`
      SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'bitacora_archivos'
    `)
    if (checkTable.recordset.length > 0) {
      const req = pool.request()
      req.input('id_usuario', sql.Int, Number(id_usuario) || 1)
      req.input('id_distrito', sql.Int, id_distrito ? Number(id_distrito) : null)
      req.input('id_acciones_educativas', sql.Int, id_acciones_educativas ? Number(id_acciones_educativas) : null)
      req.input('tipo_archivo', sql.VarChar(50), String(tipo_archivo || 'DOCUMENTO').slice(0, 50))
      req.input('nombre_archivo', sql.VarChar(255), String(nombre_archivo || '').slice(0, 255))
      req.input('ruta_archivo', sql.VarChar(500), String(ruta_archivo || '').slice(0, 500))
      req.input('accion', sql.VarChar(20), String(accion || 'OTRO').slice(0, 20))
      req.input('motivo', sql.VarChar(250), String(motivo || 'Operación autorizada').slice(0, 250))
      req.input('confirmacion_seguridad', sql.VarChar(50), confirmacion_seguridad ? String(confirmacion_seguridad).slice(0, 50) : null)
      req.input('ip_address', sql.VarChar(45), String(ip_address || '127.0.0.1').replace(/^::ffff:/, '').slice(0, 45))
      req.input('user_agent', sql.VarChar(255), String(user_agent || '').slice(0, 255))
      await req.query(`
        INSERT INTO bitacora_archivos (
          id_usuario, id_distrito, id_acciones_educativas, tipo_archivo,
          nombre_archivo, ruta_archivo, accion, motivo,
          confirmacion_seguridad, ip_address, user_agent, fecha_registro
        )
        VALUES (
          @id_usuario, @id_distrito, @id_acciones_educativas, @tipo_archivo,
          @nombre_archivo, @ruta_archivo, @accion, @motivo,
          @confirmacion_seguridad, @ip_address, @user_agent, GETDATE()
        )
      `)
    }
  } catch (err) {
    console.warn('[BITACORA_ARCHIVOS] No se pudo insertar registro:', err.message)
  }
}

// Navegación de directorios con raíz fijada en 2027
export const getArchivosTree = async (req, res, next) => {
  try {
    let { folder = '' } = req.query
    const baseDir = await getBase2027Dir()
    let cleanFolder = sanitizePath(folder)

    // Aislamiento estricto por distrito: operadores distritales (rol 1) confinados a su propio DD
    const rol = Number(req.user?.permiso || req.user?.idpermiso || req.user?.id_tipousuario || 1)
    if (rol === 1) {
      const userDistrito = Number(req.user?.idsede !== undefined && req.user?.idsede !== null ? req.user.idsede : (req.user?.id_distrito || 0))
      const userDistritoKey = `DD${userDistrito}`
      if (!cleanFolder || cleanFolder === '' || cleanFolder === '.') {
        cleanFolder = userDistritoKey
      } else if (!cleanFolder.startsWith(userDistritoKey)) {
        return res.status(403).json({ success: false, message: 'Acceso restringido: No tienes permiso para consultar archivos de otro órgano distrital.' })
      }
    }

    const targetDir = path.resolve(baseDir, cleanFolder)

    // Seguridad: prevenir Path Traversal
    if (!targetDir.startsWith(baseDir)) {
      return res.status(403).json({ success: false, message: 'Ruta no permitida' })
    }

    let entries = []
    try {
      entries = await fs.readdir(targetDir, { withFileTypes: true })
    } catch (e) {
      // Directorio no existe o vacío
      entries = []
    }

    const items = []
    for (const entry of entries) {
      const isDir = entry.isDirectory()
      let size = 0
      let modified = null
      
      if (!isDir) {
        try {
          const stats = await fs.stat(path.join(targetDir, entry.name))
          size = stats.size
          modified = stats.mtime
        } catch (e) {}
      }

      items.push({
        name: entry.name,
        isDir,
        path: path.join(cleanFolder, entry.name).replace(/\\/g, '/'),
        size,
        modified
      })
    }

    // Ordenar carpetas primero
    items.sort((a, b) => {
      if (a.isDir === b.isDir) return a.name.localeCompare(b.name)
      return a.isDir ? -1 : 1
    })

    return res.json({ success: true, data: items })
  } catch (error) {
    return next(error)
  }
}

export const deleteArchivo = async (req, res, next) => {
  try {
    const rol = Number(req.user?.permiso || req.user?.idpermiso || req.user?.id_tipousuario || 1)
    if (rol < 2) {
      return res.status(403).json({ success: false, message: 'Acceso restringido: Solo el personal administrador puede eliminar archivos del repositorio.' })
    }

    const { filepath, confirmationWord, motivo } = req.body
    const baseDir = await getBase2027Dir()
    const cleanPath = sanitizePath(filepath)
    const targetPath = path.resolve(baseDir, cleanPath)

    if (!targetPath.startsWith(baseDir)) {
      return res.status(403).json({ success: false, message: 'Ruta no permitida' })
    }

    // Reto de seguridad: Validar que se haya escrito la palabra ELIMINAR
    if (String(confirmationWord || '').trim().toUpperCase() !== 'ELIMINAR') {
      return res.status(400).json({
        success: false,
        message: 'Reto de seguridad no superado. Debes escribir la palabra exacta "ELIMINAR" para desbloquear la eliminación.'
      })
    }

    await fs.unlink(targetPath)

    // Auditoría en bitácora de archivos 2027
    const idUsuario = req.user?.idusuario || req.user?.id_usuario || 1
    const ipOrigen = req.ip || req.connection?.remoteAddress || '127.0.0.1'
    const ddMatch = cleanPath.match(/DD0?(\d+)/i)
    const idDistritoPath = ddMatch ? Number(ddMatch[1]) : null
    const extArchivo = path.extname(cleanPath).replace('.', '').toUpperCase() || 'ARCHIVO'
    await registrarBitacoraArchivo({
      id_usuario: idUsuario,
      id_distrito: idDistritoPath,
      tipo_archivo: extArchivo,
      accion: 'ELIMINACION',
      ruta_archivo: `2027/${cleanPath}`,
      nombre_archivo: path.basename(cleanPath),
      motivo: motivo || 'Eliminación manual por reto de seguridad superado',
      confirmacion_seguridad: 'ELIMINAR',
      ip_address: ipOrigen,
      user_agent: req.headers['user-agent'] || ''
    })

    // Notificación en sistema
    await crearNotificacion({
      tipo: 'archivo_actualizado',
      titulo: 'Archivo eliminado por administrador',
      mensaje: `El archivo ${path.basename(cleanPath)} ha sido eliminado por el usuario ID ${idUsuario}.`,
      idsede_origen: 0,
      idsede_destino: 0,
      idusuario_destino: 0
    })

    return res.json({ success: true, message: 'Archivo eliminado y registrado en la bitácora de auditoría correctamente.' })
  } catch (error) {
    return next(error)
  }
}

export const deleteCarpeta = async (req, res, next) => {
  try {
    const rol = Number(req.user?.permiso || req.user?.idpermiso || req.user?.id_tipousuario || 1)
    if (rol !== 3) {
      return res.status(403).json({
        success: false,
        message: 'Acceso restringido: Solo el Super Administrador puede eliminar carpetas del repositorio.'
      })
    }

    const { folderpath, confirmationWord, motivo } = req.body
    if (String(confirmationWord || '').trim().toUpperCase() !== 'ELIMINAR') {
      return res.status(400).json({
        success: false,
        message: 'Reto de seguridad no superado. Debes escribir la palabra exacta "ELIMINAR" para confirmar.'
      })
    }

    const baseDir = await getBase2027Dir()
    const cleanPath = sanitizePath(folderpath)
    if (!cleanPath || cleanPath === '.' || cleanPath === '..') {
      return res.status(400).json({
        success: false,
        message: 'No es posible eliminar el directorio raíz del repositorio.'
      })
    }

    const targetPath = path.resolve(baseDir, cleanPath)
    if (!targetPath.startsWith(baseDir + path.sep) || targetPath === baseDir) {
      return res.status(403).json({ success: false, message: 'Ruta no permitida.' })
    }

    let stats
    try {
      stats = await fs.stat(targetPath)
    } catch (e) {
      return res.status(404).json({ success: false, message: 'La carpeta solicitada no existe.' })
    }

    if (!stats.isDirectory()) {
      return res.status(400).json({ success: false, message: 'La ruta indicada no corresponde a una carpeta.' })
    }

    await fs.rm(targetPath, { recursive: true, force: true })

    const idUsuario = req.user?.idusuario || req.user?.id_usuario || 1
    const ipOrigen = req.ip || req.connection?.remoteAddress || '127.0.0.1'
    const ddMatch = cleanPath.match(/DD0?(\d+)/i)
    const idDistritoPath = ddMatch ? Number(ddMatch[1]) : null
    const nombreCarpeta = path.basename(cleanPath)

    await registrarBitacoraArchivo({
      id_usuario: idUsuario,
      id_distrito: idDistritoPath,
      tipo_archivo: 'CARPETA',
      accion: 'ELIMINACION',
      ruta_archivo: `2027/${cleanPath}`,
      nombre_archivo: nombreCarpeta,
      motivo: motivo || 'Eliminación de carpeta por Super Administrador para regeneración limpia',
      confirmacion_seguridad: 'ELIMINAR',
      ip_address: ipOrigen,
      user_agent: req.headers['user-agent'] || ''
    })

    await crearNotificacion({
      tipo: 'archivo_actualizado',
      titulo: 'Carpeta eliminada por Super Administrador',
      mensaje: `La carpeta ${nombreCarpeta} (2027/${cleanPath}) fue eliminada del repositorio por el Super Administrador.`,
      idsede_origen: 0,
      idsede_destino: 0,
      idusuario_destino: 0
    })

    return res.json({
      success: true,
      message: `Carpeta "${nombreCarpeta}" eliminada correctamente. Se volverá a generar automáticamente al subir nuevos expedientes.`
    })
  } catch (error) {
    return next(error)
  }
}

export const cleanCarpetas = async (req, res, next) => {
  try {
    const rol = Number(req.user?.permiso || req.user?.idpermiso || req.user?.id_tipousuario || 1)
    if (rol !== 3) {
      return res.status(403).json({
        success: false,
        message: 'Acceso restringido: Solo el Super Administrador puede vaciar carpetas del repositorio.'
      })
    }

    const { parentFolder = '', confirmationWord, motivo } = req.body
    if (String(confirmationWord || '').trim().toUpperCase() !== 'ELIMINAR') {
      return res.status(400).json({
        success: false,
        message: 'Reto de seguridad no superado. Debes escribir la palabra exacta "ELIMINAR" para confirmar.'
      })
    }

    const baseDir = await getBase2027Dir()
    const cleanParent = sanitizePath(parentFolder)
    const targetParent = cleanParent ? path.resolve(baseDir, cleanParent) : baseDir

    if (targetParent !== baseDir && !targetParent.startsWith(baseDir + path.sep)) {
      return res.status(403).json({ success: false, message: 'Ruta no permitida.' })
    }

    let entries = []
    try {
      entries = await fs.readdir(targetParent, { withFileTypes: true })
    } catch (e) {
      return res.status(404).json({ success: false, message: 'El directorio indicado no existe.' })
    }

    const dirs = entries.filter((e) => e.isDirectory())
    let eliminadas = 0
    for (const dir of dirs) {
      const fullPath = path.join(targetParent, dir.name)
      await fs.rm(fullPath, { recursive: true, force: true })
      eliminadas++
    }

    const idUsuario = req.user?.idusuario || req.user?.id_usuario || 1
    const ipOrigen = req.ip || req.connection?.remoteAddress || '127.0.0.1'
    const ddMatch = cleanParent.match(/DD0?(\d+)/i)
    const idDistritoPath = ddMatch ? Number(ddMatch[1]) : null

    await registrarBitacoraArchivo({
      id_usuario: idUsuario,
      id_distrito: idDistritoPath,
      tipo_archivo: 'CARPETA',
      accion: 'ELIMINACION',
      ruta_archivo: cleanParent ? `2027/${cleanParent}/*` : '2027/*',
      nombre_archivo: `${eliminadas} carpetas`,
      motivo: motivo || 'Limpieza masiva de carpetas por Super Administrador para regeneración limpia',
      confirmacion_seguridad: 'ELIMINAR',
      ip_address: ipOrigen,
      user_agent: req.headers['user-agent'] || ''
    })

    return res.json({
      success: true,
      eliminadas,
      message: `Se eliminaron ${eliminadas} carpeta(s) correctamente. Se volverán a generar automáticamente con el nuevo formato.`
    })
  } catch (error) {
    return next(error)
  }
}

export const replaceArchivo = async (req, res, next) => {
  try {
    const rol = Number(req.user?.permiso || req.user?.idpermiso || req.user?.id_tipousuario || 1)
    if (rol < 2) {
      return res.status(403).json({ success: false, message: 'Acceso restringido: Solo el personal administrador puede reemplazar archivos directamente.' })
    }

    const { filepath } = req.body
    const file = req.files?.archivo?.[0]

    if (!file) {
      return res.status(400).json({ success: false, message: 'No se proporcionó archivo de reemplazo' })
    }

    const baseDir = await getBase2027Dir()
    const cleanPath = sanitizePath(filepath)
    const targetPath = path.resolve(baseDir, cleanPath)

    if (!targetPath.startsWith(baseDir)) {
      // Eliminar el temp file
      await fs.unlink(file.path)
      return res.status(403).json({ success: false, message: 'Ruta no permitida' })
    }

    // Sobrescribir (Mover el archivo subido al targetPath)
    await fs.copyFile(file.path, targetPath)
    await fs.unlink(file.path)

    const idUsuario = req.user?.idusuario || req.user?.id_usuario || 1
    const ipOrigen = req.ip || req.connection?.remoteAddress || '127.0.0.1'
    const ddMatch = cleanPath.match(/DD0?(\d+)/i)
    const idDistritoPath = ddMatch ? Number(ddMatch[1]) : null
    const extArchivo = path.extname(cleanPath).replace('.', '').toUpperCase() || 'ARCHIVO'
    await registrarBitacoraArchivo({
      id_usuario: idUsuario,
      id_distrito: idDistritoPath,
      tipo_archivo: extArchivo,
      accion: 'REEMPLAZO',
      ruta_archivo: `2027/${cleanPath}`,
      nombre_archivo: path.basename(cleanPath),
      motivo: req.body?.motivo || 'Reemplazo de archivo por administrador',
      ip_address: ipOrigen,
      user_agent: req.headers['user-agent'] || ''
    })

    await crearNotificacion({
      tipo: 'archivo_actualizado',
      titulo: 'Archivo reemplazado por administrador',
      mensaje: `El archivo ${path.basename(cleanPath)} ha sido actualizado en sistema.`,
      idsede_origen: 0,
      idsede_destino: 0,
      idusuario_destino: 0
    })

    return res.json({ success: true, message: 'Archivo reemplazado exitosamente' })
  } catch (error) {
    return next(error)
  }
}

/**
 * Descarga comprimida en ZIP de cualquier carpeta (Concentrado Total 2027, Distritos o Acciones)
 */
export const downloadFolderZip = async (req, res, next) => {
  try {
    const { folder = '' } = req.query
    const baseDir = await getBase2027Dir()
    let cleanFolder = sanitizePath(folder)

    // Aislamiento estricto por distrito: operadores distritales (rol 1) confinados a su propio DD
    const rol = Number(req.user?.permiso || req.user?.idpermiso || req.user?.id_tipousuario || 1)
    if (rol === 1) {
      const userDistrito = Number(req.user?.idsede !== undefined && req.user?.idsede !== null ? req.user.idsede : (req.user?.id_distrito || 0))
      const userDistritoKey = `DD${userDistrito}`
      if (!cleanFolder || cleanFolder === '' || !cleanFolder.startsWith(userDistritoKey)) {
        return res.status(403).json({ success: false, message: 'Acceso restringido: No tienes autorización para descargar archivos ni concentrados de otros distritos.' })
      }
    }

    const targetDir = path.resolve(baseDir, cleanFolder)

    // Prevenir Path Traversal
    if (!targetDir.startsWith(baseDir)) {
      return res.status(403).json({ success: false, message: 'Ruta no permitida' })
    }

    try {
      const stats = await fs.stat(targetDir)
      if (!stats.isDirectory()) {
        return res.status(400).json({ success: false, message: 'La ruta indicada no es un directorio.' })
      }
    } catch (e) {
      return res.status(404).json({ success: false, message: 'La carpeta solicitada no existe o está vacía.' })
    }

    // Nombre dinámico y descriptivo del archivo ZIP según el nivel jerárquico dentro de 2027
    let zipName = 'ARCHIVOS_2027.zip'

    if (cleanFolder === '') {
      // Estamos en la raíz 2027 -> Concentrado total de todos los distritos
      zipName = 'CONCENTRADO_TOTAL_DISTRITOS_2027.zip'
    } else if (/^DD\d+$/i.test(cleanFolder)) {
      // Estamos en un distrito específico (ej. DD1)
      const dd = cleanFolder.toUpperCase()
      zipName = `ACCIONES_EDUCATIVAS_${dd}_2027.zip`
    } else if (/^(DD\d+|CEN)\/(F\d{4}-|AE-)/i.test(cleanFolder)) {
      // Estamos dentro de una acción específica (ej. DD1/F0001-DD01-AE17-251126)
      const parts = cleanFolder.split('/')
      zipName = `EXPEDIENTE_${parts[1].toUpperCase()}.zip`
    } else if (cleanFolder) {
      const lastSegment = path.basename(cleanFolder).toUpperCase()
      zipName = `EXPEDIENTE_${lastSegment}.zip`
    }

    // Archivo temporal
    const tempZipPath = path.join(os.tmpdir(), `sicec_${Date.now()}_${Math.random().toString(36).substring(7)}.zip`)

    // Generar compresión ultra-rápida nativa
    await zipFolder(targetDir, tempZipPath)

    // Enviar al cliente
    res.download(tempZipPath, zipName, async (err) => {
      try {
        await fs.unlink(tempZipPath)
      } catch (unlinkErr) {
        // ignore
      }
      if (err && !res.headersSent) {
        return next(err)
      }
    })
  } catch (error) {
    console.error('[ARCHIVOS] Error en compresión ZIP:', error)
    return next(error)
  }
}
