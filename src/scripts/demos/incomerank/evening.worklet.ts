/** lib/engine.ts on the audio thread. */
import { dsp, type Data, type Msg } from "./lib/engine";

declare const sampleRate: number;
declare function registerProcessor(name: string, processor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
interface Birth {
  processorOptions: { data: Data; seed: number };
}

registerProcessor(
  "evening",
  class extends AudioWorkletProcessor {
    private engine;
    private on = true;
    constructor({ processorOptions: { data, seed } }: Birth) {
      super();
      this.engine = dsp(sampleRate, data, seed);
      this.port.onmessage = (m: MessageEvent<Msg>) => {
        if (m.data[0] === "gone") this.on = false;
        else this.engine.send(m.data);
      };
    }
    process(_: unknown, [out]: Float32Array[][]): boolean {
      this.engine.process(out[0], out[1] ?? out[0]);
      return this.on;
    }
  },
);
