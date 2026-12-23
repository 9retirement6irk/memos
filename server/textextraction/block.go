package textextraction

import "strings"

// A drawing's text lives in its memo as a collapsed section: a <details>
// block titled with the file's name, the text inside it as a plain code block.
// Stock Memos shows both. The code block keeps the text as it was read and
// keeps a "#word" in it from becoming a tag. The browser writes the same block
// when someone adds a file's text by hand (web/src/components/TextExtraction/
// memoBlock.ts), so each finds and replaces the other's.

const (
	blockOpen          = "<details>\n<summary>"
	blockTitle         = "</summary>\n\n"
	blockClose         = "\n\n</details>"
	drawingTitlePrefix = "Text from "
)

// escapeSummary escapes what the browser's block escapes: &, < and >.
func escapeSummary(text string) string {
	return strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;").Replace(text)
}

// textBlock is the section holding text, titled summary.
func textBlock(summary, text string) string {
	longest, run := 0, 0
	for _, char := range text {
		if char == '`' {
			run++
			longest = max(longest, run)
		} else {
			run = 0
		}
	}
	fence := strings.Repeat("`", max(3, longest+1))
	return blockOpen + escapeSummary(summary) + blockTitle + fence + "text\n" + strings.TrimSpace(text) + "\n" + fence + blockClose
}

// findBlock returns where the section of the file named filename starts and
// ends in content: the one whose title names the file, in any language.
func findBlock(content, filename string) (start, end int, found bool) {
	name := escapeSummary(filename)
	for from := 0; ; {
		at := strings.Index(content[from:], blockOpen)
		if at < 0 {
			return 0, 0, false
		}
		start = from + at
		from = start + len(blockOpen)
		// The title is one line with no tag in it.
		titleEnd := strings.IndexAny(content[from:], "<\n")
		if titleEnd < 0 || !strings.HasPrefix(content[from+titleEnd:], blockTitle) {
			continue
		}
		title := content[from : from+titleEnd]
		body := from + titleEnd + len(blockTitle)
		fence := 0
		for body+fence < len(content) && content[body+fence] == '`' {
			fence++
		}
		if fence < 3 || !strings.HasPrefix(content[body+fence:], "text\n") {
			continue
		}
		closing := "\n" + content[body:body+fence] + blockClose
		// The opening line's own newline may be the closing's, when there is no text.
		closeAt := strings.Index(content[body+fence+len("text"):], closing)
		if closeAt < 0 {
			continue
		}
		end = body + fence + len("text") + closeAt + len(closing)
		// Match the server's full filename so "page.canvas.png" can't
		// replace "other-page.canvas.png". Browser titles can be localized.
		file, automatic := strings.CutPrefix(title, drawingTitlePrefix)
		if (automatic && file == name) || (!automatic && strings.Contains(title, name)) {
			return start, end, true
		}
		from = end
	}
}

// hasBlock reports whether content holds the text of the file named filename.
func hasBlock(content, filename string) bool {
	_, _, found := findBlock(content, filename)
	return found
}

// upsertBlock puts block in place of the file's older section, or at the end
// of content, after a blank line, when it has none.
func upsertBlock(content, filename, block string) string {
	if start, end, found := findBlock(content, filename); found {
		return content[:start] + block + content[end:]
	}
	kept := strings.TrimRight(content, " \t\r\n")
	if kept == "" {
		return block + "\n"
	}
	return kept + "\n\n" + block + "\n"
}

// removeBlock takes the file's section out of content, with the blank line
// that set it apart.
func removeBlock(content, filename string) string {
	start, end, found := findBlock(content, filename)
	if !found {
		return content
	}
	before := strings.TrimRight(content[:start], " \t\r\n")
	after := strings.TrimLeft(content[end:], "\r\n")
	switch {
	case before == "":
		return after
	case after == "":
		return before + "\n"
	default:
		return before + "\n\n" + after
	}
}
