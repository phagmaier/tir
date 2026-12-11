import { loadDictionary } from "./dictionary.ts";
import { answer, type SpellingRequest } from "./spelling-requests.ts";
import { answerCalls } from "./worker-calls.ts";

const dictionary = loadDictionary();

answerCalls(async (request: SpellingRequest) => answer(await dictionary, request));
