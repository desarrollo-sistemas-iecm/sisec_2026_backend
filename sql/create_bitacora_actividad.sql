-- ============================================================================
-- SISEC 2027 — Tabla de Bitácora de Actividad (Inicios de Sesión y APIs)
-- Base de datos: sisec_2027_dev
-- Registra:
--   1. Inicios de sesión de Distritos, Administradores y Superadministradores
--      (distrito, fecha, hora, dispositivo, sistema operativo, navegador, IP)
--   2. APIs consumidas (excluyendo GET):
--      - Distritos: Programación, Captura, Reportes, Envío de Mensajes y Ediciones
--      - Admin / Superadmin: Lo anterior + todas las APIs de Administración
-- ============================================================================

CREATE TABLE sisec_2027_dev.dbo.bitacora_actividad (
    id_bitacora        INT IDENTITY(1,1) NOT NULL,
    id_usuario         INT NOT NULL,
    usuario            VARCHAR(50) COLLATE Modern_Spanish_CI_AS NOT NULL,
    rol                VARCHAR(30) COLLATE Modern_Spanish_CI_AS NOT NULL,
    id_distrito        INT NULL,
    distrito           VARCHAR(20) COLLATE Modern_Spanish_CI_AS NULL,
    fecha              DATE NOT NULL,
    hora               VARCHAR(8) COLLATE Modern_Spanish_CI_AS NOT NULL,
    dispositivo        VARCHAR(100) COLLATE Modern_Spanish_CI_AS NOT NULL,
    sistema_operativo  VARCHAR(100) COLLATE Modern_Spanish_CI_AS NOT NULL,
    navegador          VARCHAR(80) COLLATE Modern_Spanish_CI_AS NULL,
    tipo_evento        VARCHAR(30) COLLATE Modern_Spanish_CI_AS NOT NULL,
    modulo             VARCHAR(50) COLLATE Modern_Spanish_CI_AS NOT NULL,
    metodo_http        VARCHAR(10) COLLATE Modern_Spanish_CI_AS NOT NULL,
    api_consumida      VARCHAR(255) COLLATE Modern_Spanish_CI_AS NOT NULL,
    accion_descripcion VARCHAR(250) COLLATE Modern_Spanish_CI_AS NOT NULL,
    estatus_http       INT NULL,
    ip_address         VARCHAR(45) COLLATE Modern_Spanish_CI_AS NULL,
    user_agent         VARCHAR(300) COLLATE Modern_Spanish_CI_AS NULL,
    fecha_alta         DATETIME NOT NULL CONSTRAINT DF_bitacora_actividad_fecha_alta DEFAULT GETDATE(),
    CONSTRAINT PK_bitacora_actividad PRIMARY KEY (id_bitacora),
    CONSTRAINT FK_bitacora_actividad_usuario FOREIGN KEY (id_usuario)
        REFERENCES sisec_2027_dev.dbo.usuarios(id_usuario)
);

CREATE NONCLUSTERED INDEX IX_bitacora_actividad_fecha
    ON sisec_2027_dev.dbo.bitacora_actividad (fecha DESC, hora DESC);

CREATE NONCLUSTERED INDEX IX_bitacora_actividad_distrito
    ON sisec_2027_dev.dbo.bitacora_actividad (id_distrito ASC, rol ASC, modulo ASC);

CREATE NONCLUSTERED INDEX IX_bitacora_actividad_usuario
    ON sisec_2027_dev.dbo.bitacora_actividad (id_usuario ASC, fecha_alta DESC);
