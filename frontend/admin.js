const API = 'http://localhost:3000/api';
const token = localStorage.getItem('token');
const usuario = JSON.parse(localStorage.getItem('usuario'));
let ultimoCorteData = null;
let socioEstadoPendiente = null;
let socioEditandoId = null;
let toastTimer = null;

function mostrarToast(mensaje, tipo = 'err') {
    const toast = document.getElementById('toast');
    if (!toast) return;

    window.clearTimeout(toastTimer);
    toast.textContent = mensaje;
    toast.className = `toast ${tipo}`;
    window.requestAnimationFrame(() => toast.classList.add('show'));
    toastTimer = window.setTimeout(() => toast.classList.remove('show'), 3200);
}

const authHeaders = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}`
};

if (!token || !usuario || usuario.rol !== 'ADMIN') {
    window.location.href = 'login.html';
} else {
    document.getElementById('admin-nombre').textContent = usuario.nombre_completo;

    document.querySelectorAll('.module-nav-item[data-modulo]').forEach((btn) => {
        btn.addEventListener('click', () => mostrarModulo(btn.dataset.modulo, btn));
    });
    document.getElementById('btn-cerrar-sesion').addEventListener('click', cerrarSesion);
    document.getElementById('pago-socio').addEventListener('change', cargarCargosPendientesSocio);
    document.getElementById('btn-generar-corte').addEventListener('click', consultarCorteCaja);
    document.getElementById('btn-exportar-csv').addEventListener('click', exportarCorteCSV);
    document.getElementById('btn-imprimir-corte').addEventListener('click', imprimirCorteCaja);

    document.getElementById('form-pago').addEventListener('submit', registrarPago);
    document.getElementById('form-cuotas-mensuales').addEventListener('submit', generarCuotasMensuales);
    document.getElementById('form-cargo-extra').addEventListener('submit', crearCargoExtraordinario);
    document.getElementById('form-egreso').addEventListener('submit', registrarEgreso);
    document.getElementById('form-socio').addEventListener('submit', crearSocio);
    document.getElementById('btn-cancelar-estado-socio').addEventListener('click', cerrarModalEstadoSocio);
    document.getElementById('btn-confirmar-estado-socio').addEventListener('click', cambiarEstadoSocio);
    document.getElementById('btn-cancelar-editar-socio').addEventListener('click', cerrarModalEditarSocio);
    document.getElementById('form-editar-socio').addEventListener('submit', guardarCambiosSocio);
    document.getElementById('modal-estado-socio').addEventListener('close', () => {
        socioEstadoPendiente = null;
    });
    document.getElementById('modal-editar-socio').addEventListener('close', () => {
        socioEditandoId = null;
    });

    configurarCamposFecha();
    cargarBalanceGlobal();
    cargarSocios();
}

function configurarCamposFecha() {
    ['cuota-vencimiento', 'extra-vencimiento', 'corte-inicio', 'corte-fin'].forEach(id => {
        const picker = document.getElementById(id);
        const display = document.getElementById(`${id}-display`);
        const actualizarFecha = () => {
            const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(picker.value);
            display.value = match ? `${match[3]}/${match[2]}/${match[1]}` : '';
        };
        const abrirSelector = () => {
            if (typeof picker.showPicker === 'function') picker.showPicker();
            else {
                picker.focus();
                picker.click();
            }
        };

        picker.addEventListener('change', actualizarFecha);
        display.addEventListener('click', abrirSelector);
        actualizarFecha();
    });
}

function formatearFecha(valor, incluirHora = false) {
    const fecha = new Date(valor);
    if (Number.isNaN(fecha.getTime())) return '-';

    const opciones = incluirHora
        ? { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }
        : { day: '2-digit', month: '2-digit', year: 'numeric' };
    return new Intl.DateTimeFormat('es-MX', opciones).format(fecha);
}

function mostrarModulo(idModulo, btn) {
    document.querySelectorAll('.section').forEach(section => section.classList.remove('active'));
    document.getElementById(idModulo).classList.add('active');

    document.getElementById('module-current-title').textContent = btn.dataset.titulo;
    document.querySelectorAll('.module-nav-item').forEach(item => {
        const isActive = item === btn;
        item.classList.toggle('active', isActive);
        if (isActive) item.setAttribute('aria-current', 'page');
        else item.removeAttribute('aria-current');
    });

    cargarBalanceGlobal();
    if (['tab-pagos', 'tab-cargos', 'tab-socios'].includes(idModulo)) {
        cargarSocios();
    }
}

async function cargarBalanceGlobal() {
    const res = await fetch(`${API}/finanzas/balance`, { headers: authHeaders });
    const data = await res.json();
    document.getElementById('kpi-recaudado').textContent = `$${parseFloat(data.total_recaudado).toFixed(2)}`;
    document.getElementById('kpi-gastado').textContent = `$${parseFloat(data.total_gastado).toFixed(2)}`;
    document.getElementById('kpi-disponible').textContent = `$${parseFloat(data.saldo_neto_disponible).toFixed(2)}`;
}

async function cargarSocios() {
    const res = await fetch(`${API}/miembros`, { headers: authHeaders });
    const socios = await res.json();

    const maxNum = socios.reduce((max, s) => {
        const match = /^SOC-(\d+)$/.exec(s.numero_socio || '');
        return match ? Math.max(max, parseInt(match[1], 10)) : max;
    }, 0);
    document.getElementById('socio-num').value = `SOC-${String(maxNum + 1).padStart(3, '0')}`;

    const tbody = document.getElementById('tabla-socios');
    const selPago = document.getElementById('pago-socio');
    const selExtra = document.getElementById('extra-socio');

    tbody.replaceChildren();
    selPago.innerHTML = '';
    selExtra.replaceChildren();
    const todosLosSocios = document.createElement('option');
    todosLosSocios.value = '';
    todosLosSocios.textContent = '-- TODOS LOS SOCIOS ACTIVOS --';
    selExtra.appendChild(todosLosSocios);

    socios.forEach(s => {
        const row = document.createElement('tr');
        [
            { label: 'No. Socio', value: s.numero_socio },
            { label: 'Nombre', value: s.nombre_completo },
            { label: 'Correo', value: s.correo },
            { label: 'Cuota Base', value: `$${parseFloat(s.cuota_mensual_base).toFixed(2)}` },
            { label: 'Estatus', value: s.activo ? 'Activo' : 'Inactivo' }
        ].forEach(({ label, value }) => {
            const cell = document.createElement('td');
            cell.dataset.label = label;
            cell.textContent = value;
            row.appendChild(cell);
        });

        const actions = document.createElement('td');
        actions.className = 'member-actions';
        actions.dataset.label = 'Acciones';

        const editarButton = document.createElement('button');
        editarButton.type = 'button';
        editarButton.className = 'member-action editar';
        editarButton.textContent = 'Editar';
        editarButton.addEventListener('click', () => abrirModalEditarSocio(s));
        actions.appendChild(editarButton);

        const estadoButton = document.createElement('button');
        estadoButton.type = 'button';
        estadoButton.className = `member-action ${s.activo ? 'desactivar' : 'activar'}`;
        estadoButton.textContent = s.activo ? 'Desactivar' : 'Activar';
        estadoButton.addEventListener('click', () => abrirModalEstadoSocio(s));
        actions.appendChild(estadoButton);
        row.appendChild(actions);
        tbody.appendChild(row);

        if (s.activo) {
            const opcionPago = document.createElement('option');
            opcionPago.value = s.id_usuario;
            opcionPago.textContent = `${s.numero_socio} - ${s.nombre_completo}`;
            selPago.appendChild(opcionPago);
            selExtra.appendChild(opcionPago.cloneNode(true));
        }
    });
    cargarCargosPendientesSocio();
}

async function cargarCargosPendientesSocio() {
    const idSocio = document.getElementById('pago-socio').value;
    const selCargo = document.getElementById('pago-cargo');
    selCargo.innerHTML = '';
    if (!idSocio) return;

    const res = await fetch(`${API}/miembros/${idSocio}/estado-cuenta`, { headers: authHeaders });
    const data = await res.json();
    const pendientes = data.cargos.filter(c => c.estatus !== 'LIQUIDADO');

    if (pendientes.length === 0) {
        selCargo.innerHTML = '<option value="">Sin adeudos pendientes</option>';
        return;
    }
    pendientes.forEach(c => {
        selCargo.innerHTML += `<option value="${c.id_cargo}">${c.concepto} (Saldo: $${parseFloat(c.saldo_pendiente).toFixed(2)})</option>`;
    });
}

async function registrarPago(e) {
    e.preventDefault();
    const id_cargo = parseInt(document.getElementById('pago-cargo').value, 10);
    if (!id_cargo) return mostrarToast('Este socio no tiene cargos pendientes.', 'err');

    const body = {
        id_usuario: parseInt(document.getElementById('pago-socio').value, 10),
        metodo_pago: document.getElementById('pago-metodo').value,
        referencia: document.getElementById('pago-referencia').value,
        detalles: [{ id_cargo, monto_abonado: parseFloat(document.getElementById('pago-monto').value) }]
    };

    const res = await fetch(`${API}/pagos`, { method: 'POST', headers: authHeaders, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) mostrarToast(data.mensaje);
    if (res.ok) {
        e.target.reset();
        cargarBalanceGlobal();
        cargarCargosPendientesSocio();
    }
}

async function generarCuotasMensuales(e) {
    e.preventDefault();
    const periodoAnio = Number(document.getElementById('cuota-anio').value);
    if (!Number.isInteger(periodoAnio) || periodoAnio < 2020 || periodoAnio > 2035) {
        mostrarToast('El año debe ser un número entero entre 2020 y 2035.', 'err');
        return;
    }

    const body = {
        periodo_mes: parseInt(document.getElementById('cuota-mes').value, 10),
        periodo_anio: periodoAnio,
        fecha_vencimiento: document.getElementById('cuota-vencimiento').value || null
    };
    const submitButton = e.target.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try {
        const res = await fetch(`${API}/cargos/mensuales`, { method: 'POST', headers: authHeaders, body: JSON.stringify(body) });
        const data = await res.json();
        if (!res.ok) mostrarToast(data.mensaje || 'No se pudieron generar las cuotas.');
        if (res.ok) cargarCargosPendientesSocio();
    } finally {
        submitButton.disabled = false;
    }
}

async function crearCargoExtraordinario(e) {
    e.preventDefault();
    const idVal = document.getElementById('extra-socio').value;
    const body = {
        id_usuario: idVal ? parseInt(idVal, 10) : null,
        concepto: document.getElementById('extra-concepto').value,
        monto_total: parseFloat(document.getElementById('extra-monto').value),
        fecha_vencimiento: document.getElementById('extra-vencimiento').value || null
    };
    const res = await fetch(`${API}/cargos/extraordinarios`, { method: 'POST', headers: authHeaders, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) mostrarToast(data.mensaje);
    if (res.ok) {
        e.target.reset();
        cargarCargosPendientesSocio();
    }
}

async function registrarEgreso(e) {
    e.preventDefault();
    const body = {
        concepto: document.getElementById('egreso-concepto').value,
        categoria: document.getElementById('egreso-categoria').value,
        monto: parseFloat(document.getElementById('egreso-monto').value),
        comprobante_ref: document.getElementById('egreso-comprobante').value
    };
    const res = await fetch(`${API}/egresos`, { method: 'POST', headers: authHeaders, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) mostrarToast(data.mensaje);
    if (res.ok) {
        e.target.reset();
        cargarBalanceGlobal();
    }
}

async function crearSocio(e) {
    e.preventDefault();
    const body = {
        nombre_completo: document.getElementById('socio-nombre').value,
        correo: document.getElementById('socio-correo').value,
        password: document.getElementById('socio-pass').value,
        cuota_mensual_base: parseFloat(document.getElementById('socio-cuota').value)
    };
    const res = await fetch(`${API}/miembros`, { method: 'POST', headers: authHeaders, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) mostrarToast(data.mensaje);
    if (res.ok) {
        e.target.reset();
        cargarSocios();
    }
}

function abrirModalEstadoSocio(socio) {
    const activar = !socio.activo;
    const accion = activar ? 'Activar' : 'Desactivar';
    socioEstadoPendiente = { id: socio.id_usuario, activo: activar };

    document.getElementById('modal-estado-socio-titulo').textContent = `${accion} socio`;
    document.getElementById('modal-estado-socio-pregunta').textContent =
        `¿Confirmas ${accion.toLowerCase()} a ${socio.nombre_completo}?`;
    document.getElementById('modal-estado-socio-nota').textContent = activar
        ? 'El socio podrá volver a iniciar sesión y aparecerá como activo.'
        : 'Se desactivará su acceso y se conservarán sus cargos e historial financiero.';

    const confirmButton = document.getElementById('btn-confirmar-estado-socio');
    confirmButton.textContent = `${accion} socio`;
    confirmButton.className = `modal-button ${activar ? 'activate' : 'danger'}`;
    document.getElementById('modal-estado-socio').showModal();
}

function cerrarModalEstadoSocio() {
    document.getElementById('modal-estado-socio').close();
}

function abrirModalEditarSocio(socio) {
    socioEditandoId = socio.id_usuario;
    document.getElementById('editar-socio-nombre').value = socio.nombre_completo || '';
    document.getElementById('editar-socio-correo').value = socio.correo || '';
    document.getElementById('editar-socio-cuota').value = parseFloat(socio.cuota_mensual_base).toFixed(2);
    document.getElementById('modal-editar-socio').showModal();
    document.getElementById('editar-socio-nombre').focus();
}

function cerrarModalEditarSocio() {
    document.getElementById('modal-editar-socio').close();
}

async function guardarCambiosSocio(e) {
    e.preventDefault();
    if (!socioEditandoId) return;

    const submitButton = document.getElementById('btn-confirmar-editar-socio');
    submitButton.disabled = true;

    const body = {
        nombre_completo: document.getElementById('editar-socio-nombre').value,
        correo: document.getElementById('editar-socio-correo').value,
        cuota_mensual_base: parseFloat(document.getElementById('editar-socio-cuota').value)
    };

    try {
        const res = await fetch(`${API}/miembros/${socioEditandoId}`, {
            method: 'PUT',
            headers: authHeaders,
            body: JSON.stringify(body)
        });
        const data = await res.json();
        if (!res.ok) mostrarToast(data.mensaje);
        if (res.ok) {
            cerrarModalEditarSocio();
            cargarSocios();
        }
    } finally {
        submitButton.disabled = false;
    }
}

async function cambiarEstadoSocio() {
    if (!socioEstadoPendiente) return;

    const estado = socioEstadoPendiente;
    const submitButton = document.getElementById('btn-confirmar-estado-socio');
    submitButton.disabled = true;
    try {
        const res = await fetch(`${API}/miembros/${estado.id}/estado`, {
            method: 'PATCH',
            headers: authHeaders,
            body: JSON.stringify({ activo: estado.activo })
        });
        const data = await res.json();
        if (!res.ok) mostrarToast(data.mensaje);
        if (res.ok) {
            cerrarModalEstadoSocio();
            cargarSocios();
        }
    } finally {
        submitButton.disabled = false;
    }
}

async function consultarCorteCaja() {
    const inicio = document.getElementById('corte-inicio').value;
    const fin = document.getElementById('corte-fin').value;
    const res = await fetch(`${API}/finanzas/corte-caja?inicio=${inicio}&fin=${fin}`, { headers: authHeaders });
    const data = await res.json();
    if (!res.ok) return mostrarToast(data.mensaje, 'err');

    ultimoCorteData = data;
    document.getElementById('resultado-corte').style.display = 'block';
    document.getElementById('c-inicial').textContent = `$${data.resumen.saldo_inicial.toFixed(2)}`;
    document.getElementById('c-ingresos').textContent = `$${data.resumen.total_ingresos.toFixed(2)}`;
    document.getElementById('c-egresos').textContent = `$${data.resumen.total_egresos.toFixed(2)}`;
    document.getElementById('c-flujo').textContent = `$${data.resumen.flujo_neto_periodo.toFixed(2)}`;
    document.getElementById('c-final').textContent = `$${data.resumen.saldo_final_caja.toFixed(2)}`;

    document.getElementById('corte-tabla-ingresos').innerHTML = data.detalle_ingresos.map(i => `
        <tr><td>#${i.id_pago}</td><td>${formatearFecha(i.fecha_pago, true)}</td><td>${i.miembro}</td><td>${i.concepto}</td><td>${i.metodo_pago}</td><td>$${parseFloat(i.monto_abonado).toFixed(2)}</td></tr>
    `).join('');

    document.getElementById('corte-tabla-egresos').innerHTML = data.detalle_egresos.map(eg => `
        <tr><td>#${eg.id_egreso}</td><td>${formatearFecha(eg.fecha_egreso, true)}</td><td>${eg.concepto}</td><td>${eg.categoria}</td><td>${eg.comprobante_ref || '-'}</td><td>$${parseFloat(eg.monto).toFixed(2)}</td></tr>
    `).join('');
}

function imprimirCorteCaja() {
    if (!ultimoCorteData) return mostrarToast('Primero genera el corte de caja.', 'err');
    window.print();
}

function exportarCorteCSV() {
    if (!ultimoCorteData) return mostrarToast('Primero genera el corte de caja.', 'err');
    const r = ultimoCorteData.resumen;
    let csv = `CORTE DE CAJA (${ultimoCorteData.periodo.inicio} a ${ultimoCorteData.periodo.fin})\n`;
    csv += `Saldo Inicial,${r.saldo_inicial}\nTotal Ingresos,${r.total_ingresos}\nTotal Egresos,${r.total_egresos}\nFlujo Neto,${r.flujo_neto_periodo}\nSaldo Final en Caja,${r.saldo_final_caja}\n\n`;
    csv += `DETALLE INGRESOS\nRecibo,Fecha y hora,Socio,Concepto,Metodo,Monto\n`;
    ultimoCorteData.detalle_ingresos.forEach(i => {
        csv += `${i.id_pago},"${formatearFecha(i.fecha_pago, true)}","${i.miembro}","${i.concepto}",${i.metodo_pago},${i.monto_abonado}\n`;
    });
    csv += `\nDETALLE EGRESOS\nFolio,Fecha y hora,Concepto,Categoria,Comprobante,Monto\n`;
    ultimoCorteData.detalle_egresos.forEach(e => {
        csv += `${e.id_egreso},"${formatearFecha(e.fecha_egreso, true)}","${e.concepto}","${e.categoria}","${e.comprobante_ref || ''}",${e.monto}\n`;
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Corte_Caja_${ultimoCorteData.periodo.inicio}_al_${ultimoCorteData.periodo.fin}.csv`;
    link.click();
}

function cerrarSesion() {
    localStorage.clear();
    window.location.href = 'login.html';
}
