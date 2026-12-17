CREATE DATABASE ControlAsociacionDB;
GO

USE ControlAsociacionDB;
GO


CREATE TABLE usuarios (
    id_usuario INT IDENTITY(1,1) PRIMARY KEY,
    numero_socio VARCHAR(20) NULL,
    nombre_completo VARCHAR(120) NOT NULL,
    correo VARCHAR(100) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    rol VARCHAR(15) NOT NULL CONSTRAINT CHK_usuarios_rol CHECK (rol IN ('ADMIN', 'MIEMBRO')),
    cuota_mensual_base DECIMAL(10,2) NOT NULL DEFAULT 0.00 CONSTRAINT CHK_usuarios_cuota CHECK (cuota_mensual_base >= 0),
    activo BIT NOT NULL DEFAULT 1,
    fecha_registro DATETIME NOT NULL DEFAULT GETDATE()
);
GO

CREATE UNIQUE INDEX UQ_usuarios_numero_socio 
ON usuarios(numero_socio) 
WHERE numero_socio IS NOT NULL;
GO


CREATE TABLE cargos (
    id_cargo INT IDENTITY(1,1) PRIMARY KEY,
    id_usuario INT NOT NULL,
    tipo_cargo VARCHAR(20) NOT NULL CONSTRAINT CHK_cargos_tipo CHECK (tipo_cargo IN ('CUOTA_MENSUAL', 'EXTRAORDINARIO')),
    concepto VARCHAR(150) NOT NULL,
    periodo_mes TINYINT NULL CONSTRAINT CHK_cargos_mes CHECK (periodo_mes BETWEEN 1 AND 12),
    periodo_anio SMALLINT NULL,
    monto_total DECIMAL(10,2) NOT NULL CONSTRAINT CHK_cargos_monto_total CHECK (monto_total > 0),
    monto_pagado DECIMAL(10,2) NOT NULL DEFAULT 0.00 CONSTRAINT CHK_cargos_monto_pagado CHECK (monto_pagado >= 0),
    saldo_pendiente DECIMAL(10,2) NOT NULL CONSTRAINT CHK_cargos_saldo CHECK (saldo_pendiente >= 0),
    estatus VARCHAR(15) NOT NULL DEFAULT 'PENDIENTE' CONSTRAINT CHK_cargos_estatus CHECK (estatus IN ('PENDIENTE', 'PARCIAL', 'LIQUIDADO')),
    fecha_emision DATE NOT NULL DEFAULT CAST(GETDATE() AS DATE),
    fecha_vencimiento DATE NULL,
    CONSTRAINT FK_cargos_usuarios FOREIGN KEY (id_usuario) REFERENCES usuarios(id_usuario)
);
GO


CREATE TABLE pagos (
    id_pago INT IDENTITY(1,1) PRIMARY KEY,
    id_usuario INT NOT NULL,
    registrado_por INT NOT NULL,
    fecha_pago DATETIME NOT NULL DEFAULT GETDATE(),
    monto_total_recibido DECIMAL(10,2) NOT NULL CONSTRAINT CHK_pagos_monto CHECK (monto_total_recibido > 0),
    metodo_pago VARCHAR(20) NOT NULL CONSTRAINT CHK_pagos_metodo CHECK (metodo_pago IN ('EFECTIVO', 'TRANSFERENCIA', 'TARJETA')),
    referencia VARCHAR(80) NULL,
    CONSTRAINT FK_pagos_miembro FOREIGN KEY (id_usuario) REFERENCES usuarios(id_usuario),
    CONSTRAINT FK_pagos_admin FOREIGN KEY (registrado_por) REFERENCES usuarios(id_usuario)
);
GO


CREATE TABLE detalle_pagos (
    id_detalle INT IDENTITY(1,1) PRIMARY KEY,
    id_pago INT NOT NULL,
    id_cargo INT NOT NULL,
    monto_abonado DECIMAL(10,2) NOT NULL CONSTRAINT CHK_detalle_monto CHECK (monto_abonado > 0),
    CONSTRAINT FK_detalle_pagos FOREIGN KEY (id_pago) REFERENCES pagos(id_pago),
    CONSTRAINT FK_detalle_cargos FOREIGN KEY (id_cargo) REFERENCES cargos(id_cargo)
);
GO


CREATE TABLE egresos (
    id_egreso INT IDENTITY(1,1) PRIMARY KEY,
    registrado_por INT NOT NULL,
    concepto VARCHAR(150) NOT NULL,
    categoria VARCHAR(60) NOT NULL,
    monto DECIMAL(10,2) NOT NULL CONSTRAINT CHK_egresos_monto CHECK (monto > 0),
    fecha_egreso DATETIME NOT NULL DEFAULT GETDATE(),
    comprobante_ref VARCHAR(100) NULL,
    CONSTRAINT FK_egresos_admin FOREIGN KEY (registrado_por) REFERENCES usuarios(id_usuario)
);
GO

USE ControlAsociacionDB;
GO

Select * from usuarios;
USE ControlAsociacionDB;
GO





