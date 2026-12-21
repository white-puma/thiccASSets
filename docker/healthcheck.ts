// Asks the running application whether it is well. Docker runs this every 30 seconds.
const { HOST = '0.0.0.0', PORT = '8080' } = process.env;
const host = HOST === '0.0.0.0' || HOST === '::' ? 'localhost' : HOST;

const healthy = await fetch(`http://${host}:${PORT}/healthz`).then(
  (response) => response.ok,
  () => false,
);
process.exit(healthy ? 0 : 1);
