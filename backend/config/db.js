const sql = require('mssql/msnodesqlv8');
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const dbConfig = {
    connectionString: `Driver={ODBC Driver 17 for SQL Server};Server=${process.env.DB_SERVER};Database=${process.env.DB_DATABASE};Trusted_Connection=yes;TrustServerCertificate=yes;`
};

const poolPromise = new sql.ConnectionPool(dbConfig)
    .connect()
    .then(pool => {
        console.log('Conectado exitosamente a SQL Server (LocalDB)');
        return pool;
    })
    .catch(err => {
        console.error('Error de conexión a SQL Server:', err);
        throw err;
    });

module.exports = { sql, poolPromise };