// Workers AI text generation. Keep OCR independent of the text model.
export const TEXT_MODEL = '@cf/qwen/qwen3.8-27b';
export const GPT_MODEL = '@cf/openai/gpt-oss-20b';
export const OCR_MODEL = '@cf/google/gemma-4-26b-a4b-it';
export function runStructuredAI(ai, options) {
  return ai.run(TEXT_MODEL, {...options, response_format:{type:'json_object'}, chat_template_kwargs:{enable_thinking:false}});
}
export function readStructuredAI(result) {
  const choice = result?.choices?.[0];
  if (choice?.finish_reason && choice.finish_reason !== 'stop') throw Error('Incomplete AI response');
  const raw = choice?.message?.content ?? result?.response;
  const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid AI JSON object');
  return value;
}
