const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const { sql, poolPromise } = require('./config/db');
const { registrarPago } = require('./Controlador/pagos');
const {
    registrarEgreso,
    obtenerBalanceGlobal,
    obtenerCorteCaja,
    obtenerEstadoCuenta
} = require('./Controlador/finanzas');

const app = express();
app.use(cors());
app.use(express.json());


const verificarToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        return res.status(401).json({ mensaje: 'Acceso denegado. Inicia sesión.' });
    }

    try {
        req.usuario = jwt.verify(token, process.env.JWT_SECRET);
        next();
    } catch (error) {
        return res.status(403).json({ mensaje: 'Token inválido o expirado.' });
    }
};

const soloAdmin = (req, res, next) => {
    if (req.usuario.rol !== 'ADMIN') {
        return res.status(403).json({ mensaje: 'Acceso prohibido: solo administradores.' });
    }
    next();
};

const validarPropiedadOAdmin = (req, res, next) => {
    const idSolicitado = parseInt(req.params.id_usuario, 10);
    if (req.usuario.rol === 'ADMIN' || req.usuario.id_usuario === idSolicitado) {
        return next();
    }
    return res.status(403).json({
        mensaje: 'Acceso denegado: no puedes consultar información financiera de otro socio.'
    });
};


app.post('/api/login', async (req, res) => {
    const correo = typeof req.body.correo === 'string' ? req.body.correo.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!correo || !password) {
        return res.status(400).json({ mensaje: 'Correo y contraseña son requeridos.' });
    }

    try {
        const pool = await poolPromise;
        const result = await pool.request()
            .input('correo', sql.VarChar(100), correo)
            .query(`
                SELECT id_usuario, numero_socio, nombre_completo, correo, password_hash, rol, activo
                FROM usuarios
                WHERE LOWER(correo) = LOWER(@correo)
            `);

        const usuario = result.recordset[0];
        if (!usuario || !usuario.activo) {
            return res.status(401).json({ mensaje: 'Correo o contraseña incorrectos.' });
        }

        const passwordValida = await bcrypt.compare(password, usuario.password_hash);
        if (!passwordValida) {
            return res.status(401).json({ mensaje: 'Correo o contraseña incorrectos.' });
        }

        const token = jwt.sign(
            { id_usuario: usuario.id_usuario, rol: usuario.rol },
            process.env.JWT_SECRET,
            { expiresIn: '8h' }
        );

        return res.json({
            token,
            usuario: {
                id_usuario: usuario.id_usuario,
                numero_socio: usuario.numero_socio,
                nombre_completo: usuario.nombre_completo,
                correo: usuario.correo,
                rol: usuario.rol
            }
        });
    } catch (error) {
        console.error('Error al iniciar sesion:', error);
        return res.status(500).json({ mensaje: 'Error interno del servidor.' });
    }
});


app.get('/api/miembros', verificarToken, soloAdmin, async (req, res) => {
    try {
        const pool = await poolPromise;
        const result = await pool.request().query(`
            SELECT id_usuario, numero_socio, nombre_completo, correo, cuota_mensual_base, activo
            FROM usuarios
            WHERE rol = 'MIEMBRO'
            ORDER BY id_usuario DESC
        `);
        res.json(result.recordset);
    } catch (error) {
        res.status(500).json({ mensaje: 'Error al listar miembros', error: error.message });
    }
});

app.post('/api/miembros', verificarToken, soloAdmin, async (req, res) => {
    const { nombre_completo, correo, password, cuota_mensual_base } = req.body;

    if (!nombre_completo || !correo || !password) {
        return res.status(400).json({ mensaje: 'Nombre, correo y contraseña son obligatorios.' });
    }

    try {
        const pool = await poolPromise;

        const ultimoRes = await pool.request().query(`
            SELECT ISNULL(MAX(TRY_CAST(SUBSTRING(numero_socio, 5, 10) AS INT)), 0) AS ultimo_num
            FROM usuarios
            WHERE numero_socio LIKE 'SOC-%'
        `);

        const siguienteNum = ultimoRes.recordset[0].ultimo_num + 1;
        const numero_socio = `SOC-${String(siguienteNum).padStart(3, '0')}`;
        const password_hash = await bcrypt.hash(password, 10);

        await pool.request()
            .input('numero_socio', sql.VarChar(20), numero_socio)
            .input('nombre_completo', sql.VarChar(120), nombre_completo.trim())
            .input('correo', sql.VarChar(100), correo.trim().toLowerCase())
            .input('password_hash', sql.VarChar(255), password_hash)
            .input('cuota_mensual_base', sql.Decimal(10, 2), parseFloat(cuota_mensual_base) || 0)
            .query(`
                INSERT INTO usuarios (numero_socio, nombre_completo, correo, password_hash, rol, cuota_mensual_base, activo)
                VALUES (@numero_socio, @nombre_completo, @correo, @password_hash, 'MIEMBRO', @cuota_mensual_base, 1)
            `);

        res.status(201).json({
            mensaje: `Socio registrado correctamente con matrícula ${numero_socio}.`,
            numero_socio
        });
    } catch (error) {
        res.status(400).json({ mensaje: 'Error al registrar socio (revisa si el correo ya existe).', error: error.message });
    }
});

app.put('/api/miembros/:id_usuario', verificarToken, soloAdmin, async (req, res) => {
    const idUsuario = Number(req.params.id_usuario);
    const nombreCompleto = typeof req.body.nombre_completo === 'string' ? req.body.nombre_completo.trim() : '';
    const correo = typeof req.body.correo === 'string' ? req.body.correo.trim().toLowerCase() : '';
    const cuotaBaseRecibida = req.body.cuota_mensual_base;
    const cuotaMensualBase = Number(req.body.cuota_mensual_base);

    if (!Number.isInteger(idUsuario) || idUsuario <= 0) {
        return res.status(400).json({ mensaje: 'El identificador del socio no es válido.' });
    }

    if (!nombreCompleto || !correo || cuotaBaseRecibida === null || cuotaBaseRecibida === undefined || cuotaBaseRecibida === '' ||
        !Number.isFinite(cuotaMensualBase) || cuotaMensualBase < 0 || cuotaMensualBase > 99999999.99) {
        return res.status(400).json({ mensaje: 'Nombre, correo y una cuota mensual válida son obligatorios.' });
    }

    try {
        const pool = await poolPromise;
        const result = await pool.request()
            .input('id_usuario', sql.Int, idUsuario)
            .input('nombre_completo', sql.VarChar(120), nombreCompleto)
            .input('correo', sql.VarChar(100), correo)
            .input('cuota_mensual_base', sql.Decimal(10, 2), cuotaMensualBase)
            .query(`
                UPDATE usuarios
                SET nombre_completo = @nombre_completo,
                    correo = @correo,
                    cuota_mensual_base = @cuota_mensual_base
                OUTPUT INSERTED.id_usuario
                WHERE id_usuario = @id_usuario AND rol = 'MIEMBRO'
            `);

        if (result.recordset.length === 0) {
            return res.status(404).json({ mensaje: 'No se encontró el socio.' });
        }

        res.json({ mensaje: 'Los datos del socio se actualizaron correctamente.' });
    } catch (error) {
        if (error.number === 2601 || error.number === 2627) {
            return res.status(409).json({ mensaje: 'Ese correo ya está registrado.' });
        }
        console.error('Error al actualizar socio:', error);
        res.status(500).json({ mensaje: 'Error al actualizar los datos del socio.' });
    }
});

app.patch('/api/miembros/:id_usuario/estado', verificarToken, soloAdmin, async (req, res) => {
    const idUsuario = Number(req.params.id_usuario);
    const activo = req.body.activo;

    if (!Number.isInteger(idUsuario) || idUsuario <= 0) {
        return res.status(400).json({ mensaje: 'El identificador del socio no es válido.' });
    }

    if (typeof activo !== 'boolean') {
        return res.status(400).json({ mensaje: 'El estado del socio debe ser activo o inactivo.' });
    }

    try {
        const pool = await poolPromise;
        const result = await pool.request()
            .input('id_usuario', sql.Int, idUsuario)
            .input('activo', sql.Bit, activo)
            .query(`
                UPDATE usuarios
                SET activo = @activo
                OUTPUT INSERTED.id_usuario
                WHERE id_usuario = @id_usuario AND rol = 'MIEMBRO'
            `);

        if (result.recordset.length === 0) {
            return res.status(404).json({ mensaje: 'No se encontró el socio.' });
        }

        res.json({
            mensaje: activo
                ? 'Socio activado correctamente.'
                : 'Socio desactivado. Su historial financiero se conservó.'
        });
    } catch (error) {
        console.error('Error al cambiar el estado del socio:', error);
        res.status(500).json({ mensaje: 'Error al cambiar el estado del socio.' });
    }
});

app.delete('/api/miembros/:id_usuario', verificarToken, soloAdmin, async (req, res) => {
    const idUsuario = Number(req.params.id_usuario);

    if (!Number.isInteger(idUsuario) || idUsuario <= 0) {
        return res.status(400).json({ mensaje: 'El identificador del socio no es válido.' });
    }

    try {
        const pool = await poolPromise;
        const result = await pool.request()
            .input('id_usuario', sql.Int, idUsuario)
            .query(`
                UPDATE usuarios
                SET activo = 0
                OUTPUT INSERTED.id_usuario
                WHERE id_usuario = @id_usuario AND rol = 'MIEMBRO' AND activo = 1
            `);

        if (result.recordset.length === 0) {
            return res.status(404).json({ mensaje: 'No se encontró un socio activo con ese identificador.' });
        }

        res.json({ mensaje: 'Socio eliminado del padrón activo. Su historial financiero se conservó.' });
    } catch (error) {
        console.error('Error al eliminar socio:', error);
        res.status(500).json({ mensaje: 'Error al eliminar el socio del padrón.' });
    }
});

app.post('/api/cargos/mensuales', verificarToken, soloAdmin, async (req, res) => {
    const { periodo_mes, periodo_anio, fecha_vencimiento } = req.body;
    const periodoMes = Number(periodo_mes);
    const periodoAnio = Number(periodo_anio);

    if (!Number.isInteger(periodoMes) || periodoMes < 1 || periodoMes > 12) {
        return res.status(400).json({ mensaje: 'El mes debe ser un entero entre 1 y 12.' });
    }

    if (!Number.isInteger(periodoAnio) || periodoAnio < 2020 || periodoAnio > 2035) {
        return res.status(400).json({ mensaje: 'El año debe ser un entero entre 2020 y 2035.' });
    }

    const meses = ['', 'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    const concepto = `Cuota Ordinaria ${meses[periodoMes]} ${periodoAnio}`;

    try {
        const pool = await poolPromise;
        const result = await pool.request()
            .input('concepto', sql.VarChar(150), concepto)
            .input('periodo_mes', sql.TinyInt, periodoMes)
            .input('periodo_anio', sql.SmallInt, periodoAnio)
            .input('fecha_vencimiento', sql.Date, fecha_vencimiento || null)
            .query(`
                INSERT INTO cargos (id_usuario, tipo_cargo, concepto, periodo_mes, periodo_anio, monto_total, monto_pagado, saldo_pendiente, estatus, fecha_emision, fecha_vencimiento)
                SELECT 
                    u.id_usuario, 'CUOTA_MENSUAL', @concepto, @periodo_mes, @periodo_anio,
                    u.cuota_mensual_base, 0.00, u.cuota_mensual_base, 'PENDIENTE', CAST(GETDATE() AS DATE), @fecha_vencimiento
                FROM usuarios u
                WHERE u.rol = 'MIEMBRO' AND u.activo = 1 AND u.cuota_mensual_base > 0
                  AND NOT EXISTS (
                      SELECT 1 FROM cargos c WITH (UPDLOCK, HOLDLOCK)
                      WHERE c.id_usuario = u.id_usuario AND c.tipo_cargo = 'CUOTA_MENSUAL' 
                        AND c.periodo_mes = @periodo_mes AND c.periodo_anio = @periodo_anio
                  )
            `);
        const creadas = result.rowsAffected[0] || 0;
        const mensaje = creadas
            ? `Se generaron ${creadas} cuotas mensuales. Las cuotas ya existentes se omitieron.`
            : 'No se generaron cuotas nuevas: ya existen para el periodo o no hay socios elegibles.';
        res.json({ mensaje, creadas });
    } catch (error) {
        res.status(500).json({ mensaje: 'Error al generar cuotas mensuales', error: error.message });
    }
});

app.post('/api/cargos/extraordinarios', verificarToken, soloAdmin, async (req, res) => {
    const { id_usuario, concepto, monto_total, fecha_vencimiento } = req.body;
    const montoNum = parseFloat(monto_total);

    if (!concepto || isNaN(montoNum) || montoNum <= 0) {
        return res.status(400).json({ mensaje: 'Concepto y monto mayor a 0 son obligatorios.' });
    }

    try {
        const pool = await poolPromise;
        if (id_usuario) {
            await pool.request()
                .input('id_usuario', sql.Int, id_usuario)
                .input('concepto', sql.VarChar(150), concepto.trim())
                .input('monto_total', sql.Decimal(10, 2), montoNum)
                .input('fecha_vencimiento', sql.Date, fecha_vencimiento || null)
                .query(`
                    INSERT INTO cargos (id_usuario, tipo_cargo, concepto, monto_total, monto_pagado, saldo_pendiente, estatus, fecha_emision, fecha_vencimiento)
                    VALUES (@id_usuario, 'EXTRAORDINARIO', @concepto, @monto_total, 0.00, @monto_total, 'PENDIENTE', CAST(GETDATE() AS DATE), @fecha_vencimiento)
                `);
            return res.status(201).json({ mensaje: 'Cargo extraordinario asignado al socio.' });
        } else {
            const result = await pool.request()
                .input('concepto', sql.VarChar(150), concepto.trim())
                .input('monto_total', sql.Decimal(10, 2), montoNum)
                .input('fecha_vencimiento', sql.Date, fecha_vencimiento || null)
                .query(`
                    INSERT INTO cargos (id_usuario, tipo_cargo, concepto, monto_total, monto_pagado, saldo_pendiente, estatus, fecha_emision, fecha_vencimiento)
                    SELECT id_usuario, 'EXTRAORDINARIO', @concepto, @monto_total, 0.00, @monto_total, 'PENDIENTE', CAST(GETDATE() AS DATE), @fecha_vencimiento
                    FROM usuarios WHERE rol = 'MIEMBRO' AND activo = 1
                `);
            return res.status(201).json({ mensaje: `Cargo asignado a ${result.rowsAffected[0]} socios activos.` });
        }
    } catch (error) {
        res.status(500).json({ mensaje: 'Error al crear cargo extraordinario', error: error.message });
    }
});


app.post('/api/pagos', verificarToken, soloAdmin, registrarPago);
app.post('/api/egresos', verificarToken, soloAdmin, registrarEgreso);
app.get('/api/finanzas/balance', verificarToken, soloAdmin, obtenerBalanceGlobal);
app.get('/api/finanzas/corte-caja', verificarToken, soloAdmin, obtenerCorteCaja);
app.get('/api/miembros/:id_usuario/estado-cuenta', verificarToken, validarPropiedadOAdmin, obtenerEstadoCuenta);

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Servidor corriendo en http://localhost:${PORT}`);
});