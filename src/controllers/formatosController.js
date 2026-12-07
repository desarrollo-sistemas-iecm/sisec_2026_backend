// Formatos controller for SISEC CC 2026 / 2027
import fs from 'fs'
import path from 'path'
import { getBasePath, loadFormatosConfig } from './adminFormatosController.js'

// Listar formatos oficiales activos para usuarios distritales y generales
export const listFormatos = (req, res) => {
  try {
    const basePath = getBasePath()
    let serverFiles = []
    if (fs.existsSync(basePath)) {
      serverFiles = fs.readdirSync(basePath)
        .filter(file => fs.statSync(path.join(basePath, file)).isFile())
    }

    const config = loadFormatosConfig()
    const rol = Number(req.user?.permiso || req.user?.idpermiso || req.user?.id_tipousuario || 1)
    const isSuperAdmin = rol === 3

    // Únicamente el Superadministrador (rol 3) ve categorías o formatos desactivados para su gestión.
    // Tanto Administradores (rol 2) como Órganos Distritales (rol 1) ven exclusivamente lo habilitado.
    const categorias = (config.categorias || [])
      .filter(cat => isSuperAdmin || cat.activo !== false)
      .map(cat => ({
        ...cat,
        archivos: (cat.archivos || []).filter(f => isSuperAdmin || f.activo !== false)
      }))
      .filter(cat => isSuperAdmin || (cat.archivos && cat.archivos.length > 0))

    return res.json({
      success: true,
      data: serverFiles,
      categorias,
      serverFiles
    })
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Error al listar formatos disponibles' })
  }
}

// Descarga segura de formato oficial
export const downloadFormato = (req, res) => {
  const { archivo } = req.params

  // Validación anti path traversal y extensiones documentales
  const safeNameRegex = /^[a-zA-Z0-9_\-\.]+\.(docx|doc|pdf|xlsx|xls)$/i
  if (!safeNameRegex.test(archivo)) {
    return res.status(400).json({ success: false, message: 'Nombre de archivo inválido.' })
  }

  const basePath = getBasePath()
  const filePath = path.resolve(basePath, archivo)

  // Extra validación: asegurarse de que no escapó el directorio base
  if (!filePath.startsWith(path.resolve(basePath))) {
    return res.status(403).json({ success: false, message: 'Acceso denegado.' })
  }

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ success: false, error: 'Archivo no encontrado' })
  }

  res.download(filePath, archivo, (err) => {
    if (err) {
      if (!res.headersSent) {
        res.status(500).json({ success: false, message: 'Error al descargar el archivo' })
      }
    }
  })
}
