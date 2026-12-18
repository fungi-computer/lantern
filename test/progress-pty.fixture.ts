import { Cli } from "../src/index.js";

const cli = new Cli({ brand: "fungi" });
process.stdin.setRawMode(true);
const hello = Promise.withResolvers<undefined>();
const tourtois = Promise.withResolvers<undefined>();
let updateHello: ((message: string) => void) | undefined;
let updateTourtois: ((message: string) => void) | undefined;
const tasks = [
  cli.task("Installing Hello", (update) => {
    updateHello = update;
    update("Hello queued");
    return hello.promise;
  }),
  cli.task("Installing Tourtois", (update) => {
    updateTourtois = update;
    update("Tourtois queued");
    return tourtois.promise;
  }),
];

// The command owns terminal input and cancellation; Cli only renders work.
process.stdin.on("data", (input: Buffer) => {
  if (input.toString() === "u") {
    updateHello?.("Hello uploading");
    updateTourtois?.("Tourtois building");
  } else {
    hello.resolve(undefined);
    tourtois.resolve(undefined);
  }
});
await Promise.all(tasks);
process.stdin.setRawMode(false);
process.stdin.pause();
