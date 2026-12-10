export const MAX_PDF_MB=5;
export const MAX_PDF=MAX_PDF_MB*1024*1024;
export const MAX_PDF_BASE64=Math.ceil(MAX_PDF/3)*4;
// Reserve bounded space for JSON metadata, in addition to the encoded file.
export const MAX_AI_BODY=MAX_PDF_BASE64+160000;
export const MAX_PAGES=8;
export const MAX_TEXT=24000;
