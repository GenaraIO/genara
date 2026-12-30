// A Markdown file imported `with { type: 'text' }`: bun bundles its text.
declare module '*.md' {
  const text: string;
  export default text;
}
