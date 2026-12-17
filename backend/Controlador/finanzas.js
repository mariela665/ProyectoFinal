const { sql, poolPromise } = require('../config/db');


const registrarEgreso = async (req, res) => {
    const { concepto, categoria, monto, comprobante_ref } = req.body;
    const registrado_por = req.usuario.id_usuario;
    const montoNum = parseFloat(monto);

    if (!concepto || !categoria || isNaN(montoNum) || montoNum <= 0) {
        return res.status(400).json({ mensaje: 'Concepto, categoría y un monto mayor a 0 son obligatorios.' });
    }

    const pool = await poolPromise;
    const transaction = new sql.Transaction(pool);

    try {
        await transaction.begin();

        // Validar saldo disponible en caja antes de descontar
        const saldoRes = await new sql.Request(transaction).query(`
            SELECT 
                ISNULL((SELECT SUM(monto_total_recibido) FROM pagos), 0) - 
                ISNULL((SELECT SUM(monto) FROM egresos), 0) AS saldo_disponible
        `);

        const saldoDisponible = parseFloat(saldoRes.recordset[0].saldo_disponible);

        if (montoNum > saldoDisponible) {
            await transaction.rollback();
            return res.status(400).json({
                mensaje: `Fondos insuficientes en caja. Saldo disponible: $${saldoDisponible.toFixed(2)}`
            });
        }

        await new sql.Request(transaction)
            .input('registrado_por', sql.Int, registrado_por)
            .input('concepto', sql.VarChar(150), concepto.trim())
            .input('categoria', sql.VarChar(60), categoria.trim())
            .input('monto', sql.Decimal(10, 2), montoNum)
            .input('comprobante_ref', sql.VarChar(100), comprobante_ref ? comprobante_ref.trim() : null)
            .query(`
                INSERT INTO egresos (registrado_por, concepto, categoria, monto, fecha_egreso, comprobante_ref)
                VALUES (@registrado_por, @concepto, @categoria, @monto, GETDATE(), @comprobante_ref)
            `);

        await transaction.commit();
        res.status(201).json({ mensaje: 'Egreso registrado y descontado del fondo acumulado.' });
    } catch (error) {
        await transaction.rollback();
        res.status(500).json({ mensaje: 'Error al registrar egreso.', error: error.message });
    }
};


const obtenerBalanceGlobal = async (req, res) => {
    try {
        const pool = await poolPromise;
        const result = await pool.request().query(`
            SELECT 
                (SELECT ISNULL(SUM(monto_total_recibido), 0) FROM pagos) AS total_recaudado,
                (SELECT ISNULL(SUM(monto), 0) FROM egresos) AS total_gastado,
                (SELECT ISNULL(SUM(monto_total_recibido), 0) FROM pagos) - 
                (SELECT ISNULL(SUM(monto), 0) FROM egresos) AS saldo_neto_disponible
        `);
        res.json(result.recordset[0]);
    } catch (error) {
        res.status(500).json({ mensaje: 'Error al obtener balance global.', error: error.message });
    }
};

const obtenerCorteCaja = async (req, res) => {
    const { inicio, fin } = req.query;

    if (!inicio || !fin) {
        return res.status(400).json({ mensaje: 'Debes proporcionar fecha inicio y fecha fin.' });
    }
    if (inicio > fin) {
        return res.status(400).json({ mensaje: 'La fecha inicial no puede ser mayor que la fecha final.' });
    }

    try {
        const pool = await poolPromise;

        const inicialRes = await pool.request()
            .input('inicio', sql.Date, inicio)
            .query(`
                SELECT 
                    (SELECT ISNULL(SUM(monto_total_recibido), 0) FROM pagos WHERE CAST(fecha_pago AS DATE) < @inicio) -
                    (SELECT ISNULL(SUM(monto), 0) FROM egresos WHERE CAST(fecha_egreso AS DATE) < @inicio) AS saldo_inicial
            `);

        const ingresosRes = await pool.request()
            .input('inicio', sql.Date, inicio)
            .input('fin', sql.Date, fin)
            .query(`
                SELECT p.id_pago, p.fecha_pago, u.numero_socio, u.nombre_completo AS miembro,
                       c.concepto, dp.monto_abonado, p.metodo_pago, p.referencia
                FROM pagos p
                INNER JOIN usuarios u ON p.id_usuario = u.id_usuario
                INNER JOIN detalle_pagos dp ON p.id_pago = dp.id_pago
                INNER JOIN cargos c ON dp.id_cargo = c.id_cargo
                WHERE CAST(p.fecha_pago AS DATE) BETWEEN @inicio AND @fin
                ORDER BY p.fecha_pago ASC
            `);

        const egresosRes = await pool.request()
            .input('inicio', sql.Date, inicio)
            .input('fin', sql.Date, fin)
            .query(`
                SELECT id_egreso, fecha_egreso, concepto, categoria, monto, comprobante_ref
                FROM egresos
                WHERE CAST(fecha_egreso AS DATE) BETWEEN @inicio AND @fin
                ORDER BY fecha_egreso ASC
            `);

        const saldo_inicial = parseFloat(inicialRes.recordset[0].saldo_inicial);
        const total_ingresos = ingresosRes.recordset.reduce((acc, row) => acc + parseFloat(row.monto_abonado), 0);
        const total_egresos = egresosRes.recordset.reduce((acc, row) => acc + parseFloat(row.monto), 0);
        const flujo_neto_periodo = total_ingresos - total_egresos;
        const saldo_final_caja = saldo_inicial + flujo_neto_periodo;

        res.json({
            periodo: { inicio, fin },
            resumen: { saldo_inicial, total_ingresos, total_egresos, flujo_neto_periodo, saldo_final_caja },
            detalle_ingresos: ingresosRes.recordset,
            detalle_egresos: egresosRes.recordset
        });
    } catch (error) {
        res.status(500).json({ mensaje: 'Error al generar el corte de caja.', error: error.message });
    }
};


const obtenerEstadoCuenta = async (req, res) => {
    const id_usuario = parseInt(req.params.id_usuario, 10);

    try {
        const pool = await poolPromise;

        const cargosRes = await pool.request()
            .input('id_usuario', sql.Int, id_usuario)
            .query(`
                SELECT id_cargo, tipo_cargo, concepto, periodo_mes, periodo_anio,
                       monto_total, monto_pagado, saldo_pendiente, estatus, fecha_emision, fecha_vencimiento
                FROM cargos
                WHERE id_usuario = @id_usuario
                ORDER BY fecha_emision DESC
            `);

        const pagosRes = await pool.request()
            .input('id_usuario', sql.Int, id_usuario)
            .query(`
                SELECT p.id_pago, p.fecha_pago, p.metodo_pago, p.referencia, c.concepto, dp.monto_abonado
                FROM pagos p
                INNER JOIN detalle_pagos dp ON p.id_pago = dp.id_pago
                INNER JOIN cargos c ON dp.id_cargo = c.id_cargo
                WHERE p.id_usuario = @id_usuario
                ORDER BY p.fecha_pago DESC
            `);

        const saldo_pendiente_total = cargosRes.recordset.reduce((acc, c) => acc + parseFloat(c.saldo_pendiente), 0);

        res.json({
            saldo_pendiente_total,
            cargos: cargosRes.recordset,
            historial_abonos: pagosRes.recordset
        });
    } catch (error) {
        res.status(500).json({ mensaje: 'Error al consultar estado de cuenta.', error: error.message });
    }
};

module.exports = { registrarEgreso, obtenerBalanceGlobal, obtenerCorteCaja, obtenerEstadoCuenta };