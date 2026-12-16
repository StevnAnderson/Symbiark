const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const src = path.join(root, "src");
const dist = path.join(root, "dist");

function copyDir(from, to) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
}

function writeCname(folder, domain) {
  fs.writeFileSync(path.join(folder, "CNAME"), `${domain}\n`);
}

copyDir(src, path.join(dist, "dev"));
copyDir(src, path.join(dist, "prod"));

writeCname(path.join(dist, "dev"), "dev-symbiark.surge.sh");
writeCname(path.join(dist, "prod"), "symbiark.surge.sh");

console.log("Built dist/dev and dist/prod from src.");
