import { errorMessage } from "./messages.ts";

interface Call<Request> {
  readonly id: number;
  readonly request: Request;
}

type Answered<Answer> =
  | { readonly id: number; readonly answer: Answer }
  | { readonly id: number; readonly error: string };

interface Waiting<Request, Answer> {
  readonly request: Request;
  resolve(answer: Answer): void;
  reject(error: Error): void;
}

interface WorkerScope {
  onmessage: ((event: MessageEvent) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
}

export class WorkerCalls<Request, Answer> {
  private worker: Worker | null = null;
  private readonly waiting = new Map<number, Waiting<Request, Answer>>();
  private next = 0;
  private readonly here: (request: Request) => Promise<Answer>;
  private readonly fallingBack: string;

  constructor(
    make: () => Worker,
    here: (request: Request) => Promise<Answer>,
    fallingBack: string,
  ) {
    this.here = here;
    this.fallingBack = fallingBack;
    try {
      this.worker = make();
    } catch (error) {
      console.error(fallingBack, error);
      return;
    }
    this.worker.addEventListener("message", ({ data }: MessageEvent<Answered<Answer>>) =>
      this.answered(data),
    );
    this.worker.addEventListener("error", (event) => this.failed(event.message));
  }

  call(request: Request): Promise<Answer> {
    const worker = this.worker;
    if (!worker) return this.here(request);
    return new Promise((resolve, reject) => {
      const id = this.next++;
      this.waiting.set(id, { request, resolve, reject });
      worker.postMessage({ id, request } satisfies Call<Request>);
    });
  }

  end(): void {
    this.worker?.terminate();
    this.worker = null;
  }

  private answered(data: Answered<Answer>): void {
    const call = this.waiting.get(data.id);
    this.waiting.delete(data.id);
    if ("answer" in data) call?.resolve(data.answer);
    else call?.reject(new Error(data.error));
  }

  private failed(message: string): void {
    console.error(this.fallingBack, message);
    this.end();
    for (const { request, resolve, reject } of this.waiting.values()) {
      this.here(request).then(resolve, reject);
    }
    this.waiting.clear();
  }
}

export function answerCalls<Request, Answer>(
  answer: (request: Request) => Answer | Promise<Answer>,
  transferred: (answer: Answer) => Transferable[] = () => [],
): void {
  const scope = globalThis as unknown as WorkerScope;
  scope.onmessage = async ({ data: { id, request } }: MessageEvent<Call<Request>>) => {
    try {
      const made = await answer(request);
      scope.postMessage({ id, answer: made } satisfies Answered<Answer>, transferred(made));
    } catch (error) {
      scope.postMessage({ id, error: errorMessage(error) } satisfies Answered<Answer>, []);
    }
  };
}
