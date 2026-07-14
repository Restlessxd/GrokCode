/* eslint-disable no-console */
const {
  findBlockedTerminalCommand,
} = require("../out/tools/terminalSafety");

const cases = [
  ["rm -rf /", true],
  ["rm -rf /*", true],
  ["rm -rf node_modules", false],
  ["rm -rf ./dist", false],
  ["rm -rf /etc", true],
  ["rm -rf ~", true],
  ["format C:", true],
  ["format c: /q", true],
  ["mkfs.ext4 /dev/sda1", true],
  ["dd if=/dev/zero of=/dev/sda", true],
  ["shutdown /s /t 0", true],
  ["reboot", true],
  ["diskpart", true],
  ["rd /s /q C:\\", true],
  ["rd /s /q C:", true],
  ["rd /s /q node_modules", false],
  ["del /s /q C:\\", true],
  ["del /s /q C:", true],
  ["Remove-Item -Recurse -Force C:\\", true],
  ["Remove-Item -Recurse -Force C:", true],
  ["Remove-Item -Recurse -Force .\\tmp", false],
  ["npm run build", false],
  ["git status", false],
  [":(){ :|:& };:", true],
  ["find / -name foo -delete", true],
  ["find . -name foo -delete", false],
  ["echo test", false],
  ["rm -rf /var/log", true],
];

let fail = 0;
for (const [cmd, expectBlock] of cases) {
  const m = findBlockedTerminalCommand(cmd, {
    useDefaults: true,
    extraPatterns: [],
  });
  const blocked = Boolean(m);
  if (blocked !== expectBlock) {
    console.log(
      "FAIL",
      JSON.stringify(cmd),
      "expected",
      expectBlock,
      "got",
      blocked,
      m && m.pattern.slice(0, 80)
    );
    fail += 1;
  } else {
    console.log("ok", expectBlock ? "BLOCK" : "allow", JSON.stringify(cmd));
  }
}

const extra = findBlockedTerminalCommand("npm publish", {
  useDefaults: true,
  extraPatterns: ["\\bnpm\\s+publish\\b"],
});
if (!extra) {
  console.log("FAIL extra pattern npm publish");
  fail += 1;
} else {
  console.log("ok BLOCK custom", "npm publish");
}

const disabled = findBlockedTerminalCommand("rm -rf /", {
  useDefaults: false,
  extraPatterns: [],
});
if (disabled) {
  console.log("FAIL defaults off should allow");
  fail += 1;
} else {
  console.log("ok allow when defaults off", "rm -rf /");
}

console.log("fails", fail);
process.exit(fail ? 1 : 0);
