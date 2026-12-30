// How every exported trace starts (S3-19). The window writes the document and the main process only
// saves one that starts like this: its policy lets nothing run but the fixed script.

/** Of the style and the script in `export-assets.ts`; export.test.ts says them if they change. */
export const STYLE_HASH = 'sha256-mkIIT4jkeD9Ze2mTftdMcEthRb/qOywSdukqE1ew0Oo=';
export const SCRIPT_HASH = 'sha256-TFNOZHvkTFP9k+fBaLlG+mMIcF5b/nH0sAaNxkxGMS8=';

const POLICY = [
  "default-src 'none'",
  `style-src '${STYLE_HASH}'`,
  `script-src '${SCRIPT_HASH}'`,
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export const DOCUMENT_HEAD = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
`;
