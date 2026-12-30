// Opt in with `/// <reference types="kiem/documents" />` in a project declaration file.
declare module '*.md' {
  const document: import('../lib/document-types.js').MarkdownDocument
  export default document
}
