import React from 'react'

interface HighlightedTextProps {
  text: string
  searchQuery: string
}

/**
 * Helper component to highlight matching text in search results
 */
export function HighlightedText({ text, searchQuery }: HighlightedTextProps): React.ReactElement {
  if (!searchQuery || !text) {
    return <>{text}</>
  }

  const lowerText = text.toLowerCase()
  const lowerQuery = searchQuery.toLowerCase()
  const matchIndex = lowerText.indexOf(lowerQuery)

  if (matchIndex === -1) {
    return <>{text}</>
  }

  const before = text.slice(0, matchIndex)
  const match = text.slice(matchIndex, matchIndex + searchQuery.length)
  const after = text.slice(matchIndex + searchQuery.length)

  return (
    <>
      {before}
      <mark>{match}</mark>
      {after}
    </>
  )
}
