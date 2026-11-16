async function waitForDatabase(connection, timeoutMs = 5000) {
  if (connection.readyState === 1) return;
  let timer, connected, failed;
  try {
    await new Promise((resolve, reject) => {
      connected = resolve;
      failed = reject;
      connection.once('connected', connected);
      connection.once('error', failed);
      timer = setTimeout(() => reject(new Error('Database connection timed out')), timeoutMs);
    });
  } finally {
    clearTimeout(timer);
    connection.off('connected', connected);
    connection.off('error', failed);
  }
}
module.exports = { waitForDatabase };
