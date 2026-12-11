// Reporte model for SISEC CC 2026
import { getPool, getNewPool, sql } from '../config/db.js'

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Convenio filter:
 *   1 = Con convenio  → AND ti.convenio = 1
 *   2 = Sin convenio  → AND ti.convenio = 0
 *   0 = Todos         → (sin filtro)
 */
const buildConvenioFilter = (convenio) => {
  if (convenio === 1) return ' AND ti.convenio = 1'
  if (convenio === 2) return ' AND ti.convenio = 0'
  return ''
}

/**
 * Criterio filter (solo cuando admin elige dto o del).
 * Requiere que el query tenga JOIN sisec_usuarios u.
 */
const buildCriterioFilter = (criterio) => {
  if (criterio === 'dto') return ' AND ti.id_distrito = @distrito'
  if (criterio === 'del')
    return ' AND u.idsede IN (SELECT idsede FROM sisecycc2024.dbo.sisec_sedes WHERE iddelegacion = @delegacion)'
  return ''
}

/**
 * Permiso filter: el operador (permiso !== 2) sólo ve su propio distrito.
 */
const buildPermisoFilter = (permiso) => {
  if (Number(permiso) < 2) return ' AND ti.id_distrito = @idsede'
  return ''
}

// ─── Columnas comunes para tipos 1, 2, 3 ─────────────────────────────────────
const COLS_DETALLE = [
  'Num', 'Distrito', 'ID', 'Taller o Intervención', 'Presencial', 'Virtual', 'Institución', 'Género',
  '0-12', '13-16', '17-20', '21-30', '31-40', '41-50', '51-61', '>62', 'TOTAL',
  'Duración', 'Fecha', 'Comentarios', 'Convenio'
]

function hslToHex(h, s, l) {
  l /= 100
  const a = (s * Math.min(l, 1 - l)) / 100
  const f = (n) => {
    const k = (n + h / 30) % 12
    const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1)
    return Math.round(255 * color).toString(16).padStart(2, '0')
  }
  return `${f(0)}${f(8)}${f(4)}`.toUpperCase()
}

function colorDesdeId(idcatcurso) {
  const hue = (idcatcurso * 137.5) % 360
  return hslToHex(hue, 65, 55)
}

function formatColorToARGB(colorStr, idcatcurso) {
  if (!colorStr) {
    return 'FF' + colorDesdeId(idcatcurso)
  }
  const clean = colorStr.replace('#', '').trim()
  if (clean.length === 6) {
    return 'FF' + clean.toUpperCase()
  }
  if (clean.length === 8) {
    return clean.toUpperCase()
  }
  return 'FF' + colorDesdeId(idcatcurso)
}

const mapRowDetalle = (row, index) => {
  const num = index + 1
  const m = [
    row.pmujeres1 || 0, row.pmujeres2 || 0, row.pmujeres3 || 0, row.pmujeres4 || 0,
    row.pmujeres5 || 0, row.pmujeres6 || 0, row.pmujeres7 || 0, row.pmujeres8 || 0,
  ]
  const hom = [
    row.phombres1 || 0, row.phombres2 || 0, row.phombres3 || 0, row.phombres4 || 0,
    row.phombres5 || 0, row.phombres6 || 0, row.phombres7 || 0, row.phombres8 || 0,
  ]
  const totalM = m.reduce((a, b) => a + b, 0)
  const totalH = hom.reduce((a, b) => a + b, 0)
  
  const duracion = `${row.duracionhrs || 0}:${String(row.duracionmin || 0).padStart(2, '0')}`
  const presencial = row.modalidad === 0 ? 'SI' : ''
  const virtual = row.modalidad === 1 ? 'SI' : ''
  const convenio = row.convenio === 1 ? 'SI' : 'NO'
  
  const argbColor = formatColorToARGB(row.color, row.idcatcurso)

  const rowM = [
    num,
    row.idsede,
    row.idcurso,
    row.curso,
    presencial,
    virtual,
    row.institucion,
    'M',
    ...m,
    totalM,
    duracion,
    row.fecha,
    row.comentarios,
    convenio,
    argbColor // Elemento extra para pasar color a exceljs
  ]
  
  const rowH = [
    num,
    row.idsede,
    row.idcurso,
    row.curso,
    presencial,
    virtual,
    row.institucion,
    'H',
    ...hom,
    totalH,
    duracion,
    row.fecha,
    row.comentarios,
    convenio,
    argbColor // Elemento extra para pasar color a exceljs
  ]
  
  return [rowM, rowH]
}

const computeFilasDetalle = (recordset) => {
  const filas = []
  recordset.forEach((row, idx) => {
    const [rowM, rowH] = mapRowDetalle(row, idx)
    filas.push(rowM)
    filas.push(rowH)
  })

  // Fila de Totales Generales al final de la tabla (columnas de edad y total de edad: de índice 8 a 16)
  const sums = new Array(9).fill(0) // 8 rangos de edad + 1 total
  filas.forEach((fila) => {
    for (let i = 0; i < 9; i++) {
      sums[i] += Number(fila[8 + i]) || 0
    }
  })

  const summaryRow = [
    'TOTALES',
    '',
    '',
    `${recordset.length} registros`,
    '',
    '',
    '',
    '',
    ...sums,
    '', // Duración
    '', // Fecha
    '', // Comentarios
    '',  // Convenio
    null // color
  ]
  filas.push(summaryRow)
  return { filas, summaryRows: 1 }
}

// ─── SELECT base de detalle (tipos 1, 2, 3) ──────────────────────────────────
const SELECT_DETALLE = `
  SELECT u.idsede,
         ti.idcurso,
         cat.descripcion AS curso,
         cat.color,
         cat.idcurso AS idcatcurso,
         ti.lugar AS institucion,
         ti.pmujeres1, ti.pmujeres2, ti.pmujeres3, ti.pmujeres4,
         ti.pmujeres5, ti.pmujeres6, ti.pmujeres7, ti.pmujeres8,
         ti.phombres1, ti.phombres2, ti.phombres3, ti.phombres4,
         ti.phombres5, ti.phombres6, ti.phombres7, ti.phombres8,
         ti.duracionhrs, ti.duracionmin,
         ti.fecha, ti.comentarios, ti.convenio,
         ti.modalidad
  FROM sisecycc2024.dbo.sisec_talleres_intervenciones ti
  JOIN sisecycc2024.dbo.sisec_usuarios u ON ti.idusuario = u.idusuario
  JOIN sisecycc2024.dbo.sisec_cat_cursos cat ON ti.idcatcurso = cat.idcurso
`

// ─── SELECT agrupado por grupos de edad (tipos 5 y 6) ────────────────────────
const SELECT_GRUPOS_EDAD = `
  SELECT
    SUM(ti.pmujeres1) AS m1,
    SUM(ti.pmujeres2) + SUM(ti.pmujeres3) AS m2,
    SUM(ti.pmujeres4) + SUM(ti.pmujeres5) + SUM(ti.pmujeres6) + SUM(ti.pmujeres7) AS m3,
    SUM(ti.pmujeres8) AS m4,
    SUM(ti.phombres1) AS h1,
    SUM(ti.phombres2) + SUM(ti.phombres3) AS h2,
    SUM(ti.phombres4) + SUM(ti.phombres5) + SUM(ti.phombres6) + SUM(ti.phombres7) AS h3,
    SUM(ti.phombres8) AS h4
  FROM sisecycc2024.dbo.sisec_talleres_intervenciones ti
  JOIN sisecycc2024.dbo.sisec_usuarios u ON ti.idusuario = u.idusuario
  JOIN sisecycc2024.dbo.sisec_cat_cursos cat ON ti.idcatcurso = cat.idcurso
  JOIN sisecycc2024.dbo.sisec_tipos_cursos_y_talleres tip ON cat.idtipo = tip.idtipo
`

const buildFilasEdad = (row) => {
  const r = row || {}
  return [
    ['0-12 años',  r.m1 || 0, r.h1 || 0, (r.m1 || 0) + (r.h1 || 0)],
    ['13-20 años', r.m2 || 0, r.h2 || 0, (r.m2 || 0) + (r.h2 || 0)],
    ['21-61 años', r.m3 || 0, r.h3 || 0, (r.m3 || 0) + (r.h3 || 0)],
    ['62+ años',   r.m4 || 0, r.h4 || 0, (r.m4 || 0) + (r.h4 || 0)],
  ]
}

// ─────────────────────────────────────────────────────────────────────────────

export const ejecutarReporte = async (filters) => {
  const pool = await getPool()
  const request = pool.request()

  // Frontend vertiente: 0=Todos, 1=Mujeres, 2=Jovenes, 3=Hombres, 4=PobGeneral(→idtipo=5)
  const vertienteIdtipo = filters.vertiente === 4 ? 5 : filters.vertiente

  request.input('fechaInic',  sql.VarChar(10), filters.fechaInic  ?? null)
  request.input('fechaFin',   sql.VarChar(10), filters.fechaFin   ?? null)
  request.input('vertiente',  sql.Int, vertienteIdtipo)
  request.input('distrito',   sql.Int, filters.distrito)
  request.input('delegacion', sql.Int, filters.delegacion)
  request.input('taller',     sql.Int, filters.taller)
  request.input('idsede',     sql.Int, filters.idsede)

  const convenioFilter = buildConvenioFilter(filters.convenio)
  const criterioFilter  = buildCriterioFilter(filters.criterio)
  const permisoFilter   = buildPermisoFilter(filters.permiso)

  // ── Fecha base filter (reutilizable) ────────────────────────────────────
  const fechaFilter = ' AND ti.fecha >= @fechaInic AND ti.fecha <= @fechaFin'

  switch (filters.tipo) {

    // ── TIPO 1: Talleres por vertiente ──────────────────────────────────────
    case 1: {
      // Vertiente: 0 → idtipo IN (1,2,3,5) | 1-3 → idtipo = @vertiente | 4 → idtipo = 5
      const vertienteSQL = vertienteIdtipo === 0
        ? 'AND cat.idtipo IN (1, 2, 3, 5)'
        : 'AND cat.idtipo = @vertiente'

      const sqlQuery = `
        ${SELECT_DETALLE}
        WHERE ti.status = 3
          ${vertienteSQL}
          ${filters.taller > 0 ? 'AND ti.idcatcurso = @taller' : ''}
          ${convenioFilter}
          ${criterioFilter}
          ${permisoFilter}
          ${fechaFilter}
        ORDER BY u.idsede, ti.fecha
      `
      const result = await request.query(sqlQuery)
      const { filas, summaryRows } = computeFilasDetalle(result.recordset)
      return {
        titulo: 'Talleres por vertiente',
        columnas: COLS_DETALLE,
        filas,
        summaryRows
      }
    }

    // ── TIPO 2: Intervenciones educativas ───────────────────────────────────
    case 2: {
      const sqlQuery = `
        ${SELECT_DETALLE}
        WHERE ti.status = 3
          AND cat.idtipo = 4
          ${filters.taller > 0 ? 'AND ti.idcatcurso = @taller' : ''}
          ${convenioFilter}
          ${criterioFilter}
          ${permisoFilter}
          ${fechaFilter}
        ORDER BY u.idsede, ti.fecha
      `
      const result = await request.query(sqlQuery)
      const colsInt = [...COLS_DETALLE]
      colsInt[3] = 'Intervención'
      const { filas, summaryRows } = computeFilasDetalle(result.recordset)
      return {
        titulo: 'Intervenciones educativas',
        columnas: colsInt,
        filas,
        summaryRows
      }
    }

    // ── TIPO 3: Talleres + Intervenciones (todos) ───────────────────────────
    case 3: {
      const sqlQuery = `
        ${SELECT_DETALLE}
        WHERE ti.status = 3
          ${convenioFilter}
          ${criterioFilter}
          ${permisoFilter}
          ${fechaFilter}
        ORDER BY u.idsede, ti.fecha
      `
      const result = await request.query(sqlQuery)
      const { filas, summaryRows } = computeFilasDetalle(result.recordset)
      return {
        titulo: 'Reporte de Talleres e Intervenciones Educativas',
        columnas: COLS_DETALLE,
        filas,
        summaryRows
      }
    }

    // ── TIPO 4: Encuestas de satisfacción (sin fechas, sin criterio) ────────
    case 4: {
      const reqEnc = pool.request()
      reqEnc.input('idsede', sql.Int, filters.idsede)

      const sqlQuery = `
        SELECT enc.id_distrito,
               enc.folio_encuesta,
               enc.edad,
               enc.genero,
               enc.etiqueta3,
               enc.etiqueta4,
               enc.etiqueta5,
               enc.etiqueta6,
               enc.etiqueta7,
               enc.fecha_alta
        FROM sisecycc2024.dbo.sisec_encuestas enc
        ${Number(filters.permiso) < 2 ? 'WHERE enc.id_distrito = @idsede' : ''}
        ORDER BY enc.id_distrito, enc.id_encuesta
      `
      const result = await reqEnc.query(sqlQuery)
      return {
        titulo: 'Reporte de encuestas aplicadas',
        columnas: ['Distrito', 'Folio', 'Edad', 'Género', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'Fecha de captura'],
        filas: result.recordset.map((row) => [
          row.id_distrito, 
          row.folio_encuesta, 
          row.edad,      
          row.genero,
          row.etiqueta3,   
          row.etiqueta4,      
          row.etiqueta5, 
          row.etiqueta6,
          row.etiqueta7,   
          null, // etiqueta8 (no existente en tabla local)
          row.fecha_alta
        ])
      }
    }

    // ── TIPO 5: Grupos de Edad — Talleres (idproyecto = 1) ──────────────────
    case 5: {
      const sqlQuery = `
        ${SELECT_GRUPOS_EDAD}
        WHERE ti.status = 3
          AND tip.idproyecto = 1
          ${permisoFilter}
          ${fechaFilter}
      `
      const result = await request.query(sqlQuery)
      return {
        titulo: 'Grupos de Edad — Talleres',
        columnas: ['Grupo de edad', 'Mujeres', 'Hombres', 'Total'],
        filas: buildFilasEdad(result.recordset[0])
      }
    }

    // ── TIPO 6: Grupos de Edad — Intervenciones (idproyecto = 2) ───────────
    case 6: {
      const sqlQuery = `
        ${SELECT_GRUPOS_EDAD}
        WHERE ti.status = 3
          AND tip.idproyecto = 2
          ${permisoFilter}
          ${fechaFilter}
      `
      const result = await request.query(sqlQuery)
      return {
        titulo: 'Grupos de Edad — Intervenciones',
        columnas: ['Grupo de edad', 'Mujeres', 'Hombres', 'Total'],
        filas: buildFilasEdad(result.recordset[0])
      }
    }

    // ── TIPO 7: Actividades Programadas NO Realizadas (status != 3) ─────────
    case 7: {
      const sqlQuery = `
        SELECT u.idsede AS distrito,
               cat.descripcion AS curso,
               tip.descripcion AS vertiente,
               ti.fecha,
               ti.lugar AS institucion,
               CASE ti.status
                 WHEN 1 THEN 'Programada'
                 WHEN 2 THEN 'En proceso'
                 ELSE 'Pendiente'
               END AS estatus
        FROM sisecycc2024.dbo.sisec_talleres_intervenciones ti
        JOIN sisecycc2024.dbo.sisec_usuarios u ON ti.idusuario = u.idusuario
        JOIN sisecycc2024.dbo.sisec_cat_cursos cat ON ti.idcatcurso = cat.idcurso
        JOIN sisecycc2024.dbo.sisec_tipos_cursos_y_talleres tip ON cat.idtipo = tip.idtipo
        WHERE ti.status != 3
          ${criterioFilter}
          ${permisoFilter}
          ${fechaFilter}
        ORDER BY u.idsede, ti.fecha
      `
      const result = await request.query(sqlQuery)
      return {
        titulo: 'Actividades Programadas No Realizadas',
        columnas: ['Distrito', 'Curso', 'Vertiente', 'Fecha', 'Institucion', 'Estatus'],
        filas: result.recordset.map((row) => [
          row.distrito, row.curso, row.vertiente, row.fecha, row.institucion, row.estatus
        ])
      }
    }

    // ── TIPO 8: Actividades Programadas Realizadas (status = 3) ────────────
    case 8: {
      const sqlQuery = `
        SELECT u.idsede AS distrito,
               cat.descripcion AS curso,
               tip.descripcion AS vertiente,
               ti.fecha,
               ti.lugar AS institucion,
               CASE WHEN ti.convenio = 1 THEN 'Si' ELSE 'No' END AS convenio,
               (ti.pmujeres1 + ti.pmujeres2 + ti.pmujeres3 + ti.pmujeres4 +
                ti.pmujeres5 + ti.pmujeres6 + ti.pmujeres7 + ti.pmujeres8) AS total_mujeres,
               (ti.phombres1 + ti.phombres2 + ti.phombres3 + ti.phombres4 +
                ti.phombres5 + ti.phombres6 + ti.phombres7 + ti.phombres8) AS total_hombres
         FROM sisecycc2024.dbo.sisec_talleres_intervenciones ti
         JOIN sisecycc2024.dbo.sisec_usuarios u ON ti.idusuario = u.idusuario
         JOIN sisecycc2024.dbo.sisec_cat_cursos cat ON ti.idcatcurso = cat.idcurso
         JOIN sisecycc2024.dbo.sisec_tipos_cursos_y_talleres tip ON cat.idtipo = tip.idtipo
         WHERE ti.status = 3
           ${criterioFilter}
           ${permisoFilter}
           ${fechaFilter}
         ORDER BY u.idsede, tip.idtipo, ti.fecha
      `
      const result = await request.query(sqlQuery)
      return {
        titulo: 'Actividades Programadas Realizadas',
        columnas: ['Distrito', 'Curso', 'Vertiente', 'Fecha', 'Institucion', 'Convenio', 'Total Mujeres', 'Total Hombres'],
        filas: result.recordset.map((row) => [
          row.distrito, row.curso, row.vertiente, row.fecha, row.institucion,
          row.convenio, row.total_mujeres, row.total_hombres
        ])
      }
    }

    // ── TIPO 9: Actividades Realizadas por Convenio (sin fechas, sin dto/del) ─
    case 9: {
      const sqlQuery = `
        SELECT
          CASE WHEN ti.convenio = 1 THEN 'Con convenio' ELSE 'Sin convenio' END AS tipo_convenio,
          tip.descripcion AS vertiente,
          COUNT(*) AS total_actividades,
          SUM(ti.pmujeres1 + ti.pmujeres2 + ti.pmujeres3 + ti.pmujeres4 +
              ti.pmujeres5 + ti.pmujeres6 + ti.pmujeres7 + ti.pmujeres8) AS total_mujeres,
          SUM(ti.phombres1 + ti.phombres2 + ti.phombres3 + ti.phombres4 +
              ti.phombres5 + ti.phombres6 + ti.phombres7 + ti.phombres8) AS total_hombres
        FROM sisecycc2024.dbo.sisec_talleres_intervenciones ti
        JOIN sisecycc2024.dbo.sisec_usuarios u ON ti.idusuario = u.idusuario
        JOIN sisecycc2024.dbo.sisec_cat_cursos cat ON ti.idcatcurso = cat.idcurso
        JOIN sisecycc2024.dbo.sisec_tipos_cursos_y_talleres tip ON cat.idtipo = tip.idtipo
        WHERE ti.status = 3
          ${permisoFilter}
        GROUP BY ti.convenio, tip.idtipo, tip.descripcion
        ORDER BY tip.idtipo, ti.convenio
      `
      const result = await request.query(sqlQuery)
      return {
        titulo: 'Actividades Realizadas por Convenio',
        columnas: ['Convenio', 'Vertiente', 'Total actividades', 'Total mujeres', 'Total hombres'],
        filas: result.recordset.map((row) => [
          row.tipo_convenio, row.vertiente, row.total_actividades, row.total_mujeres, row.total_hombres
        ])
      }
    }

    // ── TIPO 10/11: Avance acumulado por distrito (solo admin) ─────────────
    case 10:
    case 11: {
      const includeIntervenciones = filters.tipo === 11
      const sqlQuery = `
        SELECT
          ti.id_distrito,
          SUM(CASE WHEN cat.idtipo = 1 THEN 1 ELSE 0 END) AS mujeres,
          SUM(CASE WHEN cat.idtipo = 2 THEN 1 ELSE 0 END) AS jovenes,
          SUM(CASE WHEN cat.idtipo = 3 THEN 1 ELSE 0 END) AS hombres,
          SUM(CASE WHEN cat.idtipo = 5 THEN 1 ELSE 0 END) AS pob_general,
          SUM(CASE WHEN cat.idtipo = 4 THEN 1 ELSE 0 END) AS intervenciones
        FROM sisecycc2024.dbo.sisec_talleres_intervenciones ti
        JOIN sisecycc2024.dbo.sisec_cat_cursos cat ON ti.idcatcurso = cat.idcurso
        WHERE ti.status = 3
          ${fechaFilter}
        GROUP BY ti.id_distrito
        ORDER BY ti.id_distrito
      `
      const result = await request.query(sqlQuery)
      const filas = result.recordset.map((row) => {
        const talleres = (row.mujeres || 0) + (row.hombres || 0) + (row.jovenes || 0) + (row.pob_general || 0)
        const total = talleres + (includeIntervenciones ? (row.intervenciones || 0) : 0)
        const porcentaje = total ? Number(((total * 100) / 33).toFixed(2)) : 0
        return [
          row.id_distrito, 
          row.mujeres || 0, 
          row.hombres || 0, 
          row.jovenes || 0, 
          row.pob_general || 0, 
          talleres, 
          row.intervenciones || 0, 
          total, 
          porcentaje
        ]
      })

      // Fila de totales: sumamos columnas numéricas 1 a 7
      const sums = new Array(7).fill(0)
      filas.forEach((f) => {
        for (let i = 0; i < 7; i++) {
          sums[i] += Number(f[1 + i]) || 0
        }
      })
      filas.push([
        'TOTALES',
        ...sums,
        '' // porcentaje vacío al final
      ])

      return {
        titulo: includeIntervenciones
          ? 'Reporte de Avance Acumulado por Distrito (con Intervenciones)'
          : 'Reporte de Avance Acumulado por Distrito',
        columnas: ['DTTO', 'Mujeres', 'Hombres', 'Jóvenes', 'Población en General', 'Total Talleres', 'Intervenciones', 'Total de Acciones', '% Avance'],
        filas,
        summaryRows: 1
      }
    }

    // ── TIPO 12: Concentrado de talleres por demarcación territorial ────────
    case 12: {
      const sqlQuery = `
        SELECT
          del.descripcion AS delegacion,
          del.iddelegacion,
          COUNT(ti.idcurso) AS total_acciones,
          SUM(CASE WHEN ti.convenio = 1 THEN 1 ELSE 0 END) AS con_convenio,
          SUM(CASE WHEN ti.convenio = 0 THEN 1 ELSE 0 END) AS sin_convenio,
          SUM(ti.pmujeres1) AS m1, SUM(ti.pmujeres2) AS m2, SUM(ti.pmujeres3) AS m3, SUM(ti.pmujeres4) AS m4,
          SUM(ti.pmujeres5) AS m5, SUM(ti.pmujeres6) AS m6, SUM(ti.pmujeres7) AS m7, SUM(ti.pmujeres8) AS m8,
          SUM(ti.phombres1) AS h1, SUM(ti.phombres2) AS h2, SUM(ti.phombres3) AS h3, SUM(ti.phombres4) AS h4,
          SUM(ti.phombres5) AS h5, SUM(ti.phombres6) AS h6, SUM(ti.phombres7) AS h7, SUM(ti.phombres8) AS h8
        FROM sisecycc2024.dbo.sisec_delegaciones del
        LEFT JOIN sisecycc2024.dbo.sisec_sedes sed ON sed.iddelegacion = del.iddelegacion
        JOIN sisecycc2024.dbo.sisec_usuarios u ON u.idsede = sed.idsede
        JOIN sisecycc2024.dbo.sisec_talleres_intervenciones ti ON ti.idusuario = u.idusuario
        WHERE del.iddelegacion < 17
          AND ti.status = 3
          ${fechaFilter}
        GROUP BY del.descripcion, del.iddelegacion
        ORDER BY del.iddelegacion
      `
      const result = await request.query(sqlQuery)
      const filas = result.recordset.map((row) => {
        const m = [
          row.m1||0, row.m2||0, row.m3||0, row.m4||0,
          row.m5||0, row.m6||0, row.m7||0, row.m8||0
        ]
        const h = [
          row.h1||0, row.h2||0, row.h3||0, row.h4||0,
          row.h5||0, row.h6||0, row.h7||0, row.h8||0
        ]
        const subM = m.reduce((a, b) => a + b, 0)
        const subH = h.reduce((a, b) => a + b, 0)
        return [
          row.iddelegacion,
          row.delegacion,
          row.total_acciones,
          row.con_convenio,
          row.sin_convenio,
          ...m,
          subM,
          ...h,
          subH
        ]
      })

      // Fila de totales: sumamos cols 2 a 22
      const sums = new Array(21).fill(0)
      filas.forEach((f) => {
        for (let i = 0; i < 21; i++) {
          sums[i] += Number(f[2 + i]) || 0
        }
      })
      filas.push([
        'TOTALES',
        '',
        ...sums
      ])

      return {
        titulo: 'Reporte de talleres impartidos por convenio por demarcación territorial',
        columnas: [
          'Clave', 'Demarcación Territorial', 'Total de acciones', 'Con convenio', 'Sin convenio',
          'Muj 0-12', 'Muj 13-16', 'Muj 17-20', 'Muj 21-30', 'Muj 31-40', 'Muj 41-50', 'Muj 51-61', 'Muj +62', 'Subtotal Muj',
          'Hom 0-12', 'Hom 13-16', 'Hom 17-20', 'Hom 21-30', 'Hom 31-40', 'Hom 41-50', 'Hom 51-61', 'Hom +62', 'Subtotal Hom'
        ],
        filas,
        summaryRows: 1
      }
    }

    // ── TIPO 13: Concentrado de talleres por grupos de edad ─────────────────
    case 13: {
      const sqlQuery = `
        SELECT
          cat.descripcion AS curso,
          CASE
            WHEN cat.idtipo = 1 THEN 'Mujeres'
            WHEN cat.idtipo = 2 THEN 'Jóvenes'
            WHEN cat.idtipo = 3 THEN 'Hombres'
            WHEN cat.idtipo = 4 THEN 'Intervenciones'
            WHEN cat.idtipo = 5 THEN 'Población en General'
          END AS vertiente,
          COUNT(ti.idcurso) AS total_acciones,
          SUM(ti.pmujeres1) AS muj_0_12,   SUM(ti.pmujeres2) AS muj_13_16,
          SUM(ti.pmujeres3) AS muj_17_20,  SUM(ti.pmujeres4) AS muj_21_30,
          SUM(ti.pmujeres5) AS muj_31_40,  SUM(ti.pmujeres6) AS muj_41_50,
          SUM(ti.pmujeres7) AS muj_51_61,  SUM(ti.pmujeres8) AS muj_mas_62,
          SUM(ti.phombres1) AS hom_0_12,   SUM(ti.phombres2) AS hom_13_16,
          SUM(ti.phombres3) AS hom_17_20,  SUM(ti.phombres4) AS hom_21_30,
          SUM(ti.phombres5) AS hom_31_40,  SUM(ti.phombres6) AS hom_41_50,
          SUM(ti.phombres7) AS hom_51_61,  SUM(ti.phombres8) AS hom_mas_62
        FROM sisecycc2024.dbo.sisec_cat_cursos cat
        INNER JOIN sisecycc2024.dbo.sisec_talleres_intervenciones ti ON ti.idcatcurso = cat.idcurso
        WHERE ti.status = 3
          ${fechaFilter}
        GROUP BY cat.descripcion, cat.idtipo
        ORDER BY cat.idtipo, cat.descripcion
      `
      const result = await request.query(sqlQuery)
      const filas = result.recordset.map((row, idx) => {
        const m = [
          row.muj_0_12||0, row.muj_13_16||0, row.muj_17_20||0, row.muj_21_30||0,
          row.muj_31_40||0, row.muj_41_50||0, row.muj_51_61||0, row.muj_mas_62||0
        ]
        const h = [
          row.hom_0_12||0, row.hom_13_16||0, row.hom_17_20||0, row.hom_21_30||0,
          row.hom_31_40||0, row.hom_41_50||0, row.hom_51_61||0, row.hom_mas_62||0
        ]
        const subM = m.reduce((a, b) => a + b, 0)
        const subH = h.reduce((a, b) => a + b, 0)
        return [
          idx + 1,
          row.curso,
          row.vertiente,
          row.total_acciones,
          ...m,
          subM,
          ...h,
          subH
        ]
      })

      // Fila de totales: sumamos cols 3 a 21
      const sums = new Array(19).fill(0)
      filas.forEach((f) => {
        for (let i = 0; i < 19; i++) {
          sums[i] += Number(f[3 + i]) || 0
        }
      })
      filas.push([
        'TOTALES',
        '',
        '',
        ...sums
      ])

      return {
        titulo: 'Reporte de talleres e intervenciones por grupo de edad y género',
        columnas: [
          'Num', 'Nombre de taller o intervención', 'Vertientes', 'Número de Talleres o Intervenciones',
          'Muj 0-12', 'Muj 13-16', 'Muj 17-20', 'Muj 21-30', 'Muj 31-40', 'Muj 41-50', 'Muj 51-61', 'Muj +62', 'Total Muj',
          'Hom 0-12', 'Hom 13-16', 'Hom 17-20', 'Hom 21-30', 'Hom 31-40', 'Hom 41-50', 'Hom 51-61', 'Hom +62', 'Total Hom'
        ],
        filas,
        summaryRows: 1
      }
    }

    // ── TIPO 14 (legacy): Programadas, realizadas y no realizadas ───────────
    case 14: {
      const sqlQuery = `
        SELECT
          cat.idcurso,
          cat.descripcion AS curso,
          tip.descripcion AS vertiente,
          SUM(CASE WHEN ti.status IN (1,2,3) THEN 1 ELSE 0 END) AS programadas,
          SUM(CASE WHEN ti.status = 3 THEN 1 ELSE 0 END) AS realizadas,
          SUM(CASE WHEN ti.status = 2 THEN 1 ELSE 0 END) AS norealizadas
        FROM sisecycc2024.dbo.sisec_cat_cursos cat
        LEFT JOIN sisecycc2024.dbo.sisec_talleres_intervenciones ti ON cat.idcurso = ti.idcatcurso
          AND ti.fecha >= @fechaInic AND ti.fecha <= @fechaFin
        JOIN sisecycc2024.dbo.sisec_tipos_cursos_y_talleres tip ON cat.idtipo = tip.idtipo
        GROUP BY cat.idcurso, cat.descripcion, tip.descripcion
        ORDER BY cat.idcurso
      `
      const result = await request.query(sqlQuery)
      const filas = result.recordset.map((row, idx) => [
        idx + 1,
        row.idcurso,
        row.curso,
        row.vertiente,
        row.programadas || 0,
        row.realizadas || 0,
        row.norealizadas || 0
      ])

      // Fila de totales: sumamos cols 4, 5, 6
      const sums = [0, 0, 0]
      filas.forEach((f) => {
        sums[0] += f[4]
        sums[1] += f[5]
        sums[2] += f[6]
      })
      filas.push([
        'TOTAL',
        '',
        '',
        '',
        ...sums
      ])

      return {
        titulo: 'Reporte de talleres programados, realizados y no realizados',
        columnas: ['Num', 'ID', 'Nombre de taller', 'Vertientes', 'Programadas', 'Realizadas', 'No realizadas'],
        filas,
        summaryRows: 1
      }
    }

    default:
      return { titulo: 'Reporte', columnas: [], filas: [] }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// NUEVOS REPORTES INTEGRALES 2027 Y HISTÓRICOS OFICIALES
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 1. Reporte Integral de Acciones Educativas / Acciones Afirmativas (2027)
 */
export const getReporteAccionesEducativas = async (filters) => {
  const pool = await getNewPool()
  const req = pool.request()

  // Incluir TODAS las acciones educativas del distrito (Sin Capturar, Capturadas, Finalizadas y Canceladas)
  const whereClauses = ['1=1']

  // Filtro por Distrito / Permiso: Operadores (rol 1) aislados estrictamente a su distrito; Admin (2) y Superadmin (3) acceso global
  if (Number(filters.permiso) < 2) {
    req.input('distritoPermiso', sql.Int, Number(filters.idsede || 1))
    whereClauses.push('(ISNULL(u.id_distrito, 0) = @distritoPermiso)')
  } else if (filters.distrito && Number(filters.distrito) > 0) {
    req.input('distrito', sql.Int, Number(filters.distrito))
    whereClauses.push('(ISNULL(u.id_distrito, 0) = @distrito)')
  }

  // Filtro por Fecha (formato 2026-11-23)
  if (filters.fechaInic && filters.fechaFin) {
    req.input('fechaInic', sql.VarChar(10), String(filters.fechaInic).substring(0, 10))
    req.input('fechaFin', sql.VarChar(10), String(filters.fechaFin).substring(0, 10))
    whereClauses.push(`(
      (CONVERT(VARCHAR(10), c.fecha_realizacion_accion, 120) BETWEEN @fechaInic AND @fechaFin)
      OR (c.fecha_realizacion_accion IS NULL AND CONVERT(VARCHAR(10), ae.fecha_programada, 120) BETWEEN @fechaInic AND @fechaFin)
    )`)
  } else if (filters.fechaInic) {
    req.input('fechaInic', sql.VarChar(10), String(filters.fechaInic).substring(0, 10))
    whereClauses.push(`(
      CONVERT(VARCHAR(10), COALESCE(c.fecha_realizacion_accion, ae.fecha_programada), 120) = @fechaInic
    )`)
  }

  const query = `
    SELECT 
      ae.id_acciones_educativas,
      COALESCE(NULLIF(LTRIM(RTRIM(ae.folio_accion_educativa)), ''), 'Sin folio') AS folio_accion_educativa,
      ISNULL(u.id_distrito, 0) AS id_distrito,
      CASE WHEN ae.con_convenio = 1 THEN 'SI' ELSE 'NO' END AS con_convenio_texto,
      COALESCE(cat.clave_accion, '') AS clave_accion,
      COALESCE(cat.nombre_accion, 'Acción Educativa') AS nombre_accion,
      COALESCE(cv.vertiente, 'Sin vertiente') AS vertiente,
      COALESCE(NULLIF(LTRIM(RTRIM(cat.color)), ''), NULLIF(LTRIM(RTRIM(cv.color)), ''), '#6B2D8B') AS color_accion,
      COALESCE(cti.descripcion, 'Sin especificar') AS tipo_institucion,
      COALESCE(ae.nombre_institucion, '') AS nombre_institucion,
      COALESCE(ae.calle_numero, '') AS calle_numero,
      COALESCE(ae.colonia, '') AS colonia,
      COALESCE(cd.demarcacion, 'Sin especificar') AS demarcacion,
      COALESCE(ae.cp, '') AS cp,
      NULLIF(LTRIM(RTRIM(ae.grupo_poblacion_atendida)), '') AS grupo_poblacion_atendida,
      COALESCE(ae.nombre_contacto, '') AS nombre_contacto,
      COALESCE(ae.telefono_contacto, '') AS telefono_contacto,
      COALESCE(ae.num_personas_atender, 0) AS num_personas_atender,
      COALESCE(ae.nombre_cargo_persona_atendera, '') AS nombre_cargo_persona_atendera,
      CASE WHEN c.id_captura IS NULL THEN -1 ELSE COALESCE(c.modalidad, 0) END AS modalidad,
      CASE
        WHEN c.id_captura IS NULL THEN 'Pendiente'
        WHEN COALESCE(c.modalidad, 0) = 1 THEN 'Virtual'
        ELSE 'Presencial'
      END AS modalidad_texto,
      CONVERT(VARCHAR(10), ae.fecha_programada, 120) AS fecha_programada,
      CASE WHEN c.fecha_realizacion_accion IS NULL THEN '—' ELSE CONVERT(VARCHAR(10), c.fecha_realizacion_accion, 120) END AS fecha_realizacion,
      COALESCE(NULLIF(LTRIM(RTRIM(c.duracion_hora)), ''), NULLIF(LTRIM(RTRIM(ae.hora_programada)), ''), '—') AS hora_inicio,
      COALESCE(NULLIF(LTRIM(RTRIM(c.duracion_hora)), ''), NULLIF(LTRIM(RTRIM(ae.hora_programada)), ''), '—') AS hora_programada,
      CASE WHEN c.id_captura IS NULL THEN '—' ELSE COALESCE(NULLIF(LTRIM(RTRIM(c.duracion_real_actividad)), ''), '—') END AS hora_fin,
      CASE WHEN c.id_captura IS NULL THEN '—' ELSE COALESCE(NULLIF(LTRIM(RTRIM(c.duracion_real_actividad)), ''), '—') END AS duracion_real,
      ae.id_estado,
      CASE ae.id_estado
        WHEN 1 THEN 'Sin Capturar'
        WHEN 2 THEN 'Capturada'
        WHEN 3 THEN 'Finalizada'
        WHEN 4 THEN 'Cancelada'
        ELSE 'Sin Capturar'
      END AS estado_texto,
      -- Población Mujeres (6 grupos)
      COALESCE(c.G_mujeres_1, 0) AS m_1,
      COALESCE(c.G_mujeres_2, 0) AS m_2,
      COALESCE(c.G_mujeres_3, 0) AS m_3,
      COALESCE(c.G_mujeres_4, 0) AS m_4,
      COALESCE(c.G_mujeres_5, 0) AS m_5,
      COALESCE(c.G_mujeres_6, 0) AS m_6,
      (COALESCE(c.G_mujeres_1, 0) + COALESCE(c.G_mujeres_2, 0) + COALESCE(c.G_mujeres_3, 0) + COALESCE(c.G_mujeres_4, 0) + COALESCE(c.G_mujeres_5, 0) + COALESCE(c.G_mujeres_6, 0)) AS total_mujeres,
      -- Población Hombres (6 grupos)
      COALESCE(c.G_hombres_1, 0) AS h_1,
      COALESCE(c.G_hombres_2, 0) AS h_2,
      COALESCE(c.G_hombres_3, 0) AS h_3,
      COALESCE(c.G_hombres_4, 0) AS h_4,
      COALESCE(c.G_hombres_5, 0) AS h_5,
      COALESCE(c.G_hombres_6, 0) AS h_6,
      (COALESCE(c.G_hombres_1, 0) + COALESCE(c.G_hombres_2, 0) + COALESCE(c.G_hombres_3, 0) + COALESCE(c.G_hombres_4, 0) + COALESCE(c.G_hombres_5, 0) + COALESCE(c.G_hombres_6, 0)) AS total_hombres,
      -- Población Persona No Binaria (6 grupos)
      COALESCE(c.G_no_binario_1, 0) AS nb_1,
      COALESCE(c.G_no_binario_2, 0) AS nb_2,
      COALESCE(c.G_no_binario_3, 0) AS nb_3,
      COALESCE(c.G_no_binario_4, 0) AS nb_4,
      COALESCE(c.G_no_binario_5, 0) AS nb_5,
      COALESCE(c.G_no_binario_6, 0) AS nb_6,
      (COALESCE(c.G_no_binario_1, 0) + COALESCE(c.G_no_binario_2, 0) + COALESCE(c.G_no_binario_3, 0) + COALESCE(c.G_no_binario_4, 0) + COALESCE(c.G_no_binario_5, 0) + COALESCE(c.G_no_binario_6, 0)) AS total_no_binario,
      -- Población Otro (6 grupos)
      COALESCE(c.G_otro_1, 0) AS o_1,
      COALESCE(c.G_otro_2, 0) AS o_2,
      COALESCE(c.G_otro_3, 0) AS o_3,
      COALESCE(c.G_otro_4, 0) AS o_4,
      COALESCE(c.G_otro_5, 0) AS o_5,
      COALESCE(c.G_otro_6, 0) AS o_6,
      (COALESCE(c.G_otro_1, 0) + COALESCE(c.G_otro_2, 0) + COALESCE(c.G_otro_3, 0) + COALESCE(c.G_otro_4, 0) + COALESCE(c.G_otro_5, 0) + COALESCE(c.G_otro_6, 0)) AS total_otro,
      -- Población Prefiero No Decirlo (6 grupos)
      COALESCE(c.G_prefiero_no_decirlo_1, 0) AS pnd_1,
      COALESCE(c.G_prefiero_no_decirlo_2, 0) AS pnd_2,
      COALESCE(c.G_prefiero_no_decirlo_3, 0) AS pnd_3,
      COALESCE(c.G_prefiero_no_decirlo_4, 0) AS pnd_4,
      COALESCE(c.G_prefiero_no_decirlo_5, 0) AS pnd_5,
      COALESCE(c.G_prefiero_no_decirlo_6, 0) AS pnd_6,
      (COALESCE(c.G_prefiero_no_decirlo_1, 0) + COALESCE(c.G_prefiero_no_decirlo_2, 0) + COALESCE(c.G_prefiero_no_decirlo_3, 0) + COALESCE(c.G_prefiero_no_decirlo_4, 0) + COALESCE(c.G_prefiero_no_decirlo_5, 0) + COALESCE(c.G_prefiero_no_decirlo_6, 0)) AS total_pnd,
      -- Expediente (F1, EF, ES + encuestas registradas en sistema)
      CASE WHEN NULLIF(LTRIM(RTRIM(c.formato_registro_accion_pdf)), '') IS NOT NULL THEN 'SI' ELSE 'NO' END AS tiene_registro,
      CASE WHEN NULLIF(LTRIM(RTRIM(c.evidencia_fotografia)), '') IS NOT NULL THEN 'SI' ELSE 'NO' END AS tiene_foto,
      CASE WHEN NULLIF(LTRIM(RTRIM(c.encuesta_satisfaccion_pdf)), '') IS NOT NULL THEN 'SI' ELSE 'NO' END AS tiene_encuestas_pdf,
      NULLIF(LTRIM(RTRIM(c.formato_registro_accion_pdf)), '') AS archivo_registro,
      NULLIF(LTRIM(RTRIM(c.evidencia_fotografia)), '') AS archivo_foto,
      NULLIF(LTRIM(RTRIM(c.encuesta_satisfaccion_pdf)), '') AS archivo_encuestas_pdf,
      (SELECT COUNT(*) FROM encuestas e WHERE e.id_acciones_educativas = ae.id_acciones_educativas) AS total_encuestas_sistema
    FROM acciones_educativas ae
    LEFT JOIN usuarios u ON ae.id_usuario = u.id_usuario
    LEFT JOIN cat_acciones cat ON ae.id_accion = cat.id_accion
    LEFT JOIN cat_vertientes cv ON cat.id_vertiente = cv.id_vertiente
    LEFT JOIN cat_tipo_institucion cti ON ae.id_tipo_institucion = cti.id_tipo_institucion
    LEFT JOIN cat_demarcacion cd ON ae.id_demarcacion = cd.id_demarcacion
    LEFT JOIN captura c ON ae.id_acciones_educativas = c.id_acciones_educativas
    WHERE ${whereClauses.join(' AND ')}
    ORDER BY ISNULL(u.id_distrito, 0), ae.id_acciones_educativas DESC
  `

  const res = await req.query(query)
  const registros = res.recordset.map((r, idx) => {
    const totalOtras = (r.total_no_binario || 0) + (r.total_otro || 0) + (r.total_pnd || 0)
    const totalGeneral = (r.total_mujeres || 0) + (r.total_hombres || 0) + totalOtras
    return {
      num: idx + 1,
      ...r,
      total_otras: totalOtras,
      total_general: totalGeneral
    }
  })

  // Totales de resumen
  const resumen = {
    totalAcciones: registros.length,
    totalMujeres: registros.reduce((acc, r) => acc + (r.total_mujeres || 0), 0),
    totalHombres: registros.reduce((acc, r) => acc + (r.total_hombres || 0), 0),
    totalOtras: registros.reduce((acc, r) => acc + (r.total_otras || 0), 0),
    totalGeneral: registros.reduce((acc, r) => acc + (r.total_general || 0), 0),
    totalFinalizadas: registros.filter(r => r.id_estado === 3).length,
    totalCapturadas: registros.filter(r => r.id_estado === 2).length,
    totalSinCapturar: registros.filter(r => r.id_estado === 1).length,
    totalCanceladas: registros.filter(r => r.id_estado === 4).length,
    totalEncuestas: registros.reduce((acc, r) => acc + (r.total_encuestas_sistema || 0), 0)
  }

  return {
    titulo: 'Reporte de Acciones Educativas',
    registros,
    resumen
  }
}

/**
 * 2. Reporte de Encuestas de Satisfacción (2027) vinculadas a sus Acciones Educativas
 */
export const getReporteEncuestas = async (filters) => {
  const pool = await getNewPool()
  const req = pool.request()

  const whereClauses = ['1=1']

  if (Number(filters.permiso) < 2) {
    req.input('distritoPermiso', sql.Int, Number(filters.idsede || 1))
    whereClauses.push('(ISNULL(u.id_distrito, 0) = @distritoPermiso)')
  } else if (filters.distrito && Number(filters.distrito) > 0) {
    req.input('distrito', sql.Int, Number(filters.distrito))
    whereClauses.push('(ISNULL(u.id_distrito, 0) = @distrito)')
  }

  if (filters.fechaInic && filters.fechaFin) {
    req.input('fechaInic', sql.VarChar(10), String(filters.fechaInic).substring(0, 10))
    req.input('fechaFin', sql.VarChar(10), String(filters.fechaFin).substring(0, 10))
    whereClauses.push('CONVERT(VARCHAR(10), e.fecha_alta, 120) BETWEEN @fechaInic AND @fechaFin')
  } else if (filters.fechaInic) {
    req.input('fechaInic', sql.VarChar(10), String(filters.fechaInic).substring(0, 10))
    whereClauses.push('CONVERT(VARCHAR(10), e.fecha_alta, 120) = @fechaInic')
  }

  const query = `
    SELECT 
      e.id_encuestas,
      e.folio_encuesta,
      COALESCE(NULLIF(LTRIM(RTRIM(ae.folio_accion_educativa)), ''), NULLIF(LTRIM(RTRIM(e.folio_accion_educativa)), ''), 'Sin folio') AS folio_accion_educativa,
      e.consecutivo_encuesta,
      ISNULL(u.id_distrito, 0) AS id_distrito,
      COALESCE(cat.nombre_accion, 'Acción Educativa') AS nombre_accion,
      COALESCE(cat.color, '#6B2D8B') AS color_accion,
      COALESCE(CONVERT(VARCHAR(10), cap.fecha_realizacion_accion, 120), CONVERT(VARCHAR(10), ae.fecha_programada, 120), '—') AS fecha_accion,
      e.p1_edad_persona_asistente AS edad,
      CASE e.id_genero
        WHEN 1 THEN 'Mujer'
        WHEN 2 THEN 'Hombre'
        WHEN 3 THEN 'No binario'
        WHEN 4 THEN 'Otro'
        WHEN 5 THEN 'Prefiero no decirlo'
        ELSE 'No especificado'
      END AS genero,
      CONVERT(VARCHAR(10), e.fecha_alta, 120) AS fecha_registro,
      e.p3, e.p4, e.p5, e.p6, e.p7, e.p8,
      CAST(ROUND((CAST(e.p3 AS FLOAT) + e.p4 + e.p5 + e.p6 + e.p7 + e.p8) / 6.0, 2) AS DECIMAL(4,2)) AS promedio_satisfaccion,
      CASE 
        WHEN (CAST(e.p3 AS FLOAT) + e.p4 + e.p5 + e.p6 + e.p7 + e.p8) / 6.0 >= 4.5 THEN 'Excelente'
        WHEN (CAST(e.p3 AS FLOAT) + e.p4 + e.p5 + e.p6 + e.p7 + e.p8) / 6.0 >= 3.5 THEN 'Bueno'
        WHEN (CAST(e.p3 AS FLOAT) + e.p4 + e.p5 + e.p6 + e.p7 + e.p8) / 6.0 >= 2.5 THEN 'Regular'
        ELSE 'Deficiente'
      END AS nivel_satisfaccion
    FROM encuestas e
    LEFT JOIN acciones_educativas ae ON e.id_acciones_educativas = ae.id_acciones_educativas
    OUTER APPLY (
      SELECT TOP 1 c.fecha_realizacion_accion
      FROM captura c
      WHERE c.id_acciones_educativas = ae.id_acciones_educativas
      ORDER BY c.id_captura DESC
    ) cap
    LEFT JOIN usuarios u ON ae.id_usuario = u.id_usuario
    LEFT JOIN cat_acciones cat ON ae.id_accion = cat.id_accion
    WHERE ${whereClauses.join(' AND ')}
    ORDER BY ISNULL(u.id_distrito, 0), e.id_encuestas DESC
  `

  const res = await req.query(query)
  const registros = res.recordset.map((r, idx) => ({
    num: idx + 1,
    ...r
  }))

  const total = registros.length
  const promedioGlobal = total > 0
    ? (registros.reduce((acc, r) => acc + Number(r.promedio_satisfaccion || 0), 0) / total).toFixed(2)
    : 0

  const resumen = {
    totalEncuestas: total,
    promedioGlobal: Number(promedioGlobal),
    promP3: total > 0 ? (registros.reduce((acc, r) => acc + (r.p3 || 0), 0) / total).toFixed(2) : 0,
    promP4: total > 0 ? (registros.reduce((acc, r) => acc + (r.p4 || 0), 0) / total).toFixed(2) : 0,
    promP5: total > 0 ? (registros.reduce((acc, r) => acc + (r.p5 || 0), 0) / total).toFixed(2) : 0,
    promP6: total > 0 ? (registros.reduce((acc, r) => acc + (r.p6 || 0), 0) / total).toFixed(2) : 0,
    promP7: total > 0 ? (registros.reduce((acc, r) => acc + (r.p7 || 0), 0) / total).toFixed(2) : 0,
    promP8: total > 0 ? (registros.reduce((acc, r) => acc + (r.p8 || 0), 0) / total).toFixed(2) : 0,
    distribucionGenero: {
      mujeres: registros.filter(r => r.genero === 'Mujer').length,
      hombres: registros.filter(r => r.genero === 'Hombre').length,
      noBinario: registros.filter(r => r.genero === 'No binario').length,
      otro: registros.filter(r => r.genero === 'Otro').length,
      prefieroNoDecirlo: registros.filter(r => r.genero === 'Prefiero no decirlo').length,
      otros: registros.filter(r => !['Mujer', 'Hombre'].includes(r.genero)).length
    }
  }

  return {
    titulo: 'Reporte de Encuestas de Satisfacción',
    registros,
    resumen
  }
}

/**
 * 3. Reporte Histórico de Talleres e Intervenciones Educativas (sisecycc2024)
 * Estructura oficial del formato histórico con desglose M y H
 */
export const getReporteHistorico = async (filters) => {
  const pool = await getPool()
  const req = pool.request()

  const whereClauses = ['1=1']

  if (Number(filters.permiso) < 2) {
    req.input('distritoPermiso', sql.Int, Number(filters.idsede || 1))
    whereClauses.push('(COALESCE(ti.id_distrito, u.idsede, 1) = @distritoPermiso)')
  } else if (filters.distrito && Number(filters.distrito) > 0) {
    req.input('distrito', sql.Int, Number(filters.distrito))
    whereClauses.push('(COALESCE(ti.id_distrito, u.idsede, 1) = @distrito)')
  }

  if (filters.fechaInic && filters.fechaFin) {
    req.input('fechaInic', sql.VarChar(10), String(filters.fechaInic).substring(0, 10))
    req.input('fechaFin', sql.VarChar(10), String(filters.fechaFin).substring(0, 10))
    whereClauses.push('ti.fecha >= @fechaInic AND ti.fecha <= @fechaFin')
  } else if (filters.fechaInic) {
    req.input('fechaInic', sql.VarChar(10), String(filters.fechaInic).substring(0, 10))
    whereClauses.push('ti.fecha = @fechaInic')
  }

  const query = `
    SELECT 
      ti.idcurso,
      COALESCE(ti.id_distrito, u.idsede, 1) AS id_distrito,
      COALESCE(cc.descripcion, 'Taller o Intervención') AS curso,
      CASE WHEN ti.modalidad = 0 THEN 'SI' ELSE '' END AS presencial,
      CASE WHEN ti.modalidad = 1 THEN 'SI' ELSE '' END AS virtual,
      COALESCE(ti.lugar, '') AS institucion,
      ti.duracionhrs,
      ti.duracionmin,
      ti.fecha,
      COALESCE(ti.comentarios, '') AS comentarios,
      CASE WHEN ti.convenio = 1 THEN 'SI' ELSE 'NO' END AS convenio,
      -- Población Mujeres (8 rangos)
      COALESCE(ti.pmujeres1, 0) AS m1,
      COALESCE(ti.pmujeres2, 0) AS m2,
      COALESCE(ti.pmujeres3, 0) AS m3,
      COALESCE(ti.pmujeres4, 0) AS m4,
      COALESCE(ti.pmujeres5, 0) AS m5,
      COALESCE(ti.pmujeres6, 0) AS m6,
      COALESCE(ti.pmujeres7, 0) AS m7,
      COALESCE(ti.pmujeres8, 0) AS m8,
      -- Población Hombres (8 rangos)
      COALESCE(ti.phombres1, 0) AS h1,
      COALESCE(ti.phombres2, 0) AS h2,
      COALESCE(ti.phombres3, 0) AS h3,
      COALESCE(ti.phombres4, 0) AS h4,
      COALESCE(ti.phombres5, 0) AS h5,
      COALESCE(ti.phombres6, 0) AS h6,
      COALESCE(ti.phombres7, 0) AS h7,
      COALESCE(ti.phombres8, 0) AS h8
    FROM sisecycc2024.dbo.sisec_talleres_intervenciones ti
    LEFT JOIN sisecycc2024.dbo.sisec_cat_cursos cc ON ti.idcatcurso = cc.idcurso
    LEFT JOIN sisecycc2024.dbo.sisec_usuarios u ON ti.idusuario = u.idusuario
    WHERE ${whereClauses.join(' AND ')}
    ORDER BY COALESCE(ti.id_distrito, u.idsede, 1), ti.fecha DESC, ti.idcurso DESC
  `

  const res = await req.query(query)
  const registros = res.recordset.map((r, idx) => {
    const totalM = (r.m1 || 0) + (r.m2 || 0) + (r.m3 || 0) + (r.m4 || 0) + (r.m5 || 0) + (r.m6 || 0) + (r.m7 || 0) + (r.m8 || 0)
    const totalH = (r.h1 || 0) + (r.h2 || 0) + (r.h3 || 0) + (r.h4 || 0) + (r.h5 || 0) + (r.h6 || 0) + (r.h7 || 0) + (r.h8 || 0)
    const duracion = `${String(r.duracionhrs || 0).padStart(2, '0')}:${String(r.duracionmin || 0).padStart(2, '0')}`
    return {
      num: idx + 1,
      ...r,
      total_m: totalM,
      total_h: totalH,
      total_general: totalM + totalH,
      duracion_formato: duracion
    }
  })

  const resumen = {
    totalActividades: registros.length,
    totalMujeres: registros.reduce((acc, r) => acc + (r.total_m || 0), 0),
    totalHombres: registros.reduce((acc, r) => acc + (r.total_h || 0), 0),
    totalGeneral: registros.reduce((acc, r) => acc + (r.total_general || 0), 0),
    presenciales: registros.filter(r => r.presencial === 'SI').length,
    virtuales: registros.filter(r => r.virtual === 'SI').length,
    conConvenio: registros.filter(r => r.convenio === 'SI').length
  }

  return {
    titulo: 'Reporte Histórico de Talleres e Intervenciones Educativas',
    registros,
    resumen
  }
}
