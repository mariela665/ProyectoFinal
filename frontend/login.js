document.getElementById('form-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const correo = document.getElementById('correo').value;
    const password = document.getElementById('password').value;
    const errorDiv = document.getElementById('mensaje-error');
    errorDiv.textContent = '';

    try {
        const respuesta = await fetch('http://localhost:3000/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ correo, password })
        });

        const datos = await respuesta.json();

        if (!respuesta.ok) {
            errorDiv.textContent = datos.mensaje || 'Error al iniciar sesión';
            return;
        }

        localStorage.setItem('token', datos.token);
        localStorage.setItem('usuario', JSON.stringify(datos.usuario));

        if (datos.usuario.rol === 'ADMIN') {
            window.location.href = 'admin.html';
        } else {
            window.location.href = 'miembro.html';
        }
    } catch (error) {
        errorDiv.textContent = 'No se pudo conectar con el servidor.';
    }
});
