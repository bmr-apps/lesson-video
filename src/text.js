// 한국어 문장 나누기 — 자막·간이 구성이 함께 씁니다.
// 마침표·물음표·느낌표·말줄임표(뒤에 따옴표·괄호 허용) 뒤의 공백에서 자르고,
// '…다./…요./…죠./…까?' 처럼 한글 종결어미 바로 뒤에 공백 없이 다음 문장이 붙은 경우도 자릅니다. (3.5 같은 소수는 자르지 않음)
// 서버 함수(supabase/functions/lesson-video-fn/index.ts)의 splitSentences 와 같은 규칙입니다.
const SENTENCE_SPLIT = /(?<=[.!?。！？…]["'”’)\]]*)\s+|(?<=[다요죠까네][.!?。！？])(?=[가-힣A-Za-z])/;

export function splitSentences(text) {
  return String(text ?? '').replace(/\r/g, '').split(/\n+/)
    .flatMap((line) => line.replace(/[ \t]+/g, ' ').trim().split(SENTENCE_SPLIT))
    .map((s) => s.trim()).filter(Boolean);
}
