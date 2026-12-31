import { memo } from 'react'

// The input is the output of JSON.stringify with a two-space indent. Render
// tokens as text, including untrusted keys containing markup or escapes.
function highlight(line: string) {
  return line
    .split(/("(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?|true|false|null)/g)
    .map((part, i, parts) => {
      if (!(i % 2)) return part
      const token = part[0] === '"' ? (parts[i + 1]?.startsWith(':') ? 'key' : 'string') : 'value'
      return (
        <span className={'schema-' + token} key={i}>
          {part}
        </span>
      )
    })
}

// Keep short field descriptors together. Only whitespace introduced by
// JSON.stringify is removed. Embedded line breaks are escaped in JSON.
function compactFields(text: string) {
  return text.replace(/\{\n(?: +"(?:[^"\\]|\\.)*": (?=[-"\dtfn]).+\n){1,3} +\}/g, (block) =>
    block.length <= 110 ? block.replace(/\n +/g, ' ') : block
  )
}

export default memo(function SchemaCode({ content }: { content: string }) {
  // Avoid building tens of thousands of spans for unusually large schemas.
  if (content.length > 256_000) return <pre className="schema-code p-4">{content}</pre>
  return (
    <pre className="schema-code">
      {compactFields(content)
        .split('\n')
        .map((line, i) => (
          <span key={i} className="schema-line">
            {highlight(line)}
            {'\n'}
          </span>
        ))}
    </pre>
  )
})
