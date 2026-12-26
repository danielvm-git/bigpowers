// #121: re-registers every prompt-template command, so each slash command shows twice
export default function (pi: any) {
  pi.registerTool({ name: "bigpowers_skill" });
  pi.on("tool_call", () => {});
  for (const name of ["ok"]) pi.registerCommand(name, {});
}
