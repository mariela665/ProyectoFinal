const { sql, poolPromise } = require('../config/db');

// Registrar un pago 
const registrarPago = async (req, res) => {
    
    const { id_usuario, metodo_pago, referencia, detalles } = req.body;
    const registrado_por = req.usuario.id_usuario;

    if (!detalles || detalles.length === 0) {
        return res.status(400).json({ mensaje: 'Debes especificar al menos un cargo a abonar.' });
    }

    const pool = await poolPromise;
    const transaction = new sql.Transaction(pool);

    try {
        await transaction.begin();

        //  Validar cada cargo y calcular el monto total recibido
        let montoTotalRecibido = 0;

        for (const item of detalles) {
            const montoAbonado = parseFloat(item.monto_abonado);
            if (isNaN(montoAbonado) || montoAbonado <= 0) {
                throw new Error('El monto abonado debe ser mayor a 0.');
            }

            const cargoRes = await new sql.Request(transaction)
                .input('id_cargo', sql.Int, item.id_cargo)
                .input('id_usuario', sql.Int, id_usuario)
                .query(`
                    SELECT id_cargo, saldo_pendiente, monto_pagado, monto_total 
                    FROM cargos 
                    WHERE id_cargo = @id_cargo AND id_usuario = @id_usuario
                `);

            const cargo = cargoRes.recordset[0];
            if (!cargo) {
                throw new Error(`El cargo #${item.id_cargo} no existe o no pertenece a este socio.`);
            }

            if (montoAbonado > parseFloat(cargo.saldo_pendiente)) {
                throw new Error(`El abono ($${montoAbonado}) excede el saldo pendiente ($${cargo.saldo_pendiente}) del cargo #${item.id_cargo}.`);
            }

            montoTotalRecibido += montoAbonado;
        }

        //  Insertar encabezado en la tabla pagos
        const pagoInsert = await new sql.Request(transaction)
            .input('id_usuario', sql.Int, id_usuario)
            .input('registrado_por', sql.Int, registrado_por)
            .input('monto_total_recibido', sql.Decimal(10, 2), montoTotalRecibido)
            .input('metodo_pago', sql.VarChar(20), metodo_pago)
            .input('referencia', sql.VarChar(80), referencia || null)
            .query(`
                INSERT INTO pagos (id_usuario, registrado_por, fecha_pago, monto_total_recibido, metodo_pago, referencia)
                OUTPUT INSERTED.id_pago
                VALUES (@id_usuario, @registrado_por, GETDATE(), @monto_total_recibido, @metodo_pago, @referencia)
            `);

        const id_pago = pagoInsert.recordset[0].id_pago;

        
        for (const item of detalles) {
            const montoAbonado = parseFloat(item.monto_abonado);

            await new sql.Request(transaction)
                .input('id_pago', sql.Int, id_pago)
                .input('id_cargo', sql.Int, item.id_cargo)
                .input('monto_abonado', sql.Decimal(10, 2), montoAbonado)
                .query(`
                    INSERT INTO detalle_pagos (id_pago, id_cargo, monto_abonado)
                    VALUES (@id_pago, @id_cargo, @monto_abonado)
                `);

            await new sql.Request(transaction)
                .input('id_cargo', sql.Int, item.id_cargo)
                .input('monto_abonado', sql.Decimal(10, 2), montoAbonado)
                .query(`
                    UPDATE cargos
                    SET 
                        monto_pagado = monto_pagado + @monto_abonado,
                        saldo_pendiente = saldo_pendiente - @monto_abonado,
                        estatus = CASE 
                            WHEN (saldo_pendiente - @monto_abonado) <= 0 THEN 'LIQUIDADO'
                            ELSE 'PARCIAL'
                        END
                    WHERE id_cargo = @id_cargo
                `);
        }

        await transaction.commit();
        res.status(201).json({
            mensaje: 'Pago registrado y saldos actualizados correctamente.',
            id_pago,
            monto_total_recibido: montoTotalRecibido
        });
    } catch (error) {
        await transaction.rollback();
        res.status(400).json({ mensaje: error.message });
    }
};

module.exports = { registrarPago };