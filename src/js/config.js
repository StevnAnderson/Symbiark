window.SYMBIARK_ENV = (() => {
  const host = window.location.hostname || "";
  if (host.includes("dev-symbiark") || host.includes("localhost") || host.includes("127.0.0.1")) {
    return "dev";
  }
  return "prod";
})();

console.log(`[Symbiark] Environment: ${window.SYMBIARK_ENV}`);
