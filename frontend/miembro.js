const token = localStorage.getItem('token');
const usuario = JSON.parse(localStorage.getItem('usuario'));

function formatearFecha(valor) {
    const fecha = new Date(valor);
    if (Number.isNaN(fecha.getTime())) return '-';

    return new Intl.DateTimeFormat('es-MX', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    }).format(fecha);
}

if (!token || !usuario || usuario.rol !== 'MIEMBRO') {
    window.location.href = 'login.html';
} else {
    document.getElementById('nombre-socio').textContent = usuario.nombre_completo;
    document.getElementById('num-socio').textContent = `Socio: ${usuario.numero_socio}`;
    document.getElementById('btn-cerrar-sesion').addEventListener('click', cerrarSesion);
    cargarEstadoCuenta();
}

async function cargarEstadoCuenta() {
    try {
        const res = await fetch(`http://localhost:3000/api/miembros/${usuario.id_usuario}/estado-cuenta`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();

        if (!res.ok) {
            alert(data.mensaje);
            return;
        }

        document.getElementById('saldo-total').textContent = `$${parseFloat(data.saldo_pendiente_total).toFixed(2)}`;

        const tbodyCargos = document.getElementById('tabla-cargos');
        tbodyCargos.innerHTML = data.cargos.map(c => `
            <tr>
                <td>${c.tipo_cargo === 'CUOTA_MENSUAL' ? 'Cuota Mensual' : 'Extraordinario'}</td>
                <td>${c.concepto}</td>
                <td>$${parseFloat(c.monto_total).toFixed(2)}</td>
                <td>$${parseFloat(c.monto_pagado).toFixed(2)}</td>
                <td><strong>$${parseFloat(c.saldo_pendiente).toFixed(2)}</strong></td>
                <td><span class="badge ${c.estatus}">${c.estatus}</span></td>
            </tr>
        `).join('');

        const tbodyAbonos = document.getElementById('tabla-abonos');
        tbodyAbonos.innerHTML = data.historial_abonos.map(a => `
            <tr>
                <td>#${a.id_pago}</td>
                <td>${formatearFecha(a.fecha_pago)}</td>
                <td>${a.concepto}</td>
                <td>${a.metodo_pago}</td>
                <td>${a.referencia || '-'}</td>
                <td><strong>$${parseFloat(a.monto_abonado).toFixed(2)}</strong></td>
            </tr>
        `).join('');
    } catch (err) {
        console.error(err);
    }
}

function cerrarSesion() {
    localStorage.clear();
    window.location.href = 'login.html';
}
