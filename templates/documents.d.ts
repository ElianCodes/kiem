// Opt in with `/// <reference types="kiem/documents" />` in a project declaration file.
declare module '*.md' {
  const document: import('../lib/document.js').MarkdownDocument
  export default document
}
