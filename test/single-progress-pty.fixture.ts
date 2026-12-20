import { Cli } from "../src/index.js";

const label = process.argv[2];
if (!label) throw new Error("A task label is required");
const cli = new Cli({ brand: "fungi" });
process.stdin.setRawMode(true);
const finished = Promise.withResolvers<undefined>();
process.stdin.once("data", () => {
  finished.resolve(undefined);
});
await cli.task(label, (update) => {
  update(`${label} · waiting`);
  return finished.promise;
});
process.stdin.setRawMode(false);
process.stdin.pause();
