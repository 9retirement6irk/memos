package api

import (
	"html"
	"regexp"
	"strings"
)

// flashcard is one question and its answer, as a flashcard deck memo writes it.
type flashcard struct {
	Question string
	// Answer is the answer itself, which the quiz offers among its choices.
	Answer string
	// Note explains the answer: a callout in it, else what follows its first
	// paragraph (splitFlashcardAnswer). Empty when there is none.
	Note string
	// Choices are wrong answers written into the card: an answer that is a
	// task list with the right answer ticked and the wrong ones not
	// (readFlashcardChoices). The quiz offers them instead of asking the AI.
	Choices []string
}

// newFlashcard is a card from its question and the text of its answer, with
// the note and any written choices taken out.
func newFlashcard(question, text string) flashcard {
	answer, note := splitFlashcardAnswer(text)
	card := flashcard{Question: question, Answer: answer, Note: note}
	if right, wrong, ok := readFlashcardChoices(answer); ok {
		card.Answer, card.Choices = right, wrong
	}
	return card
}

// readFlashcardChoices reads a multiple-choice answer, as
// web/src/lib/flashcards.ts readChoices does: only task list items, at least
// one ticked (a right answer; several are listed together) and one not.
func readFlashcardChoices(answer string) (string, []string, bool) {
	right, wrong := []string{}, []string{}
	lines := 0
	for line := range strings.SplitSeq(answer, "\n") {
		if strings.TrimSpace(line) == "" {
			continue
		}
		lines++
		item := taskItemLine.FindStringSubmatch(line)
		if item == nil {
			return "", nil, false
		}
		if item[1] == " " {
			wrong = append(wrong, item[2])
		} else {
			right = append(right, item[2])
		}
	}
	if lines < 2 || len(right) == 0 || len(wrong) == 0 {
		return "", nil, false
	}
	return strings.Join(right, ", "), wrong, true
}

var (
	detailsOpenLine  = regexp.MustCompile(`^\s*<details(\s[^>]*)?>\s*$`)
	detailsCloseLine = regexp.MustCompile(`^\s*</details>\s*$`)
	summaryLine      = regexp.MustCompile(`^\s*<summary>(.*?)</summary>\s*$`)
	questionLine     = regexp.MustCompile(`^\s*Q:\s*(.*)$`)
	answerLine       = regexp.MustCompile(`^\s*A:\s*(.*)$`)
	calloutStart     = regexp.MustCompile(`(?i)^\s*>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][+-]?\s*(.*)$`)
	quotedLine       = regexp.MustCompile(`^\s*>\s?(.*)$`)
	blankRun         = regexp.MustCompile(`\n{3,}`)
	taskItemLine     = regexp.MustCompile(`^\s*[-*+]\s+\[([ xX])\]\s+(.*\S)\s*$`)
)

// splitFlashcardAnswer splits a card's answer from its note, as
// web/src/lib/flashcards.ts splitAnswer does: a callout (> [!NOTE], or TIP,
// IMPORTANT, WARNING, CAUTION) is the note and the rest the answer; without
// one, the first paragraph is the answer and the rest the note. A callout or
// paragraph in a section folded inside the answer stays where it is.
func splitFlashcardAnswer(text string) (string, string) {
	lines := strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
	tidy := func(part string) string { return strings.TrimSpace(blankRun.ReplaceAllString(part, "\n\n")) }
	kept, notes := []string{}, []string{}
	depth := 0
	for i := 0; i < len(lines); i++ {
		if depth == 0 {
			if start := calloutStart.FindStringSubmatch(lines[i]); start != nil {
				body := []string{}
				if title := strings.TrimSpace(start[2]); title != "" {
					body = append(body, title)
				}
				for ; i+1 < len(lines) && quotedLine.MatchString(lines[i+1]); i++ {
					body = append(body, quotedLine.FindStringSubmatch(lines[i+1])[1])
				}
				if note := strings.TrimSpace(strings.Join(body, "\n")); note != "" {
					notes = append(notes, note)
				}
				continue
			}
		}
		depth = nextDetailsDepth(depth, lines[i])
		kept = append(kept, lines[i])
	}
	if len(notes) > 0 {
		if answer := tidy(strings.Join(kept, "\n")); answer != "" {
			return answer, strings.Join(notes, "\n\n")
		}
		return strings.Join(notes, "\n\n"), ""
	}
	depth = 0
	started := false
	for i, line := range lines {
		depth = nextDetailsDepth(depth, line)
		switch {
		case depth == 0 && strings.TrimSpace(line) == "" && started:
			return tidy(strings.Join(lines[:i], "\n")), tidy(strings.Join(lines[i+1:], "\n"))
		case strings.TrimSpace(line) != "":
			started = true
		default:
		}
	}
	return tidy(text), ""
}

// nextDetailsDepth is how deep in folded sections the line after `line` is.
func nextDetailsDepth(depth int, line string) int {
	switch {
	case detailsOpenLine.MatchString(line):
		return depth + 1
	case detailsCloseLine.MatchString(line):
		return max(0, depth-1)
	default:
		return depth
	}
}

// parseFlashcards reads the cards of a #flashcards memo, as GZreader writes
// them and web/src/lib/flashcards.ts reads them: a folded section per card,
// its <summary> the question and the rest of the section the answer; or a
// "Q:" line with an "A:" line after it, the answer running on until a blank
// line or the next "Q:". Cards with no question or no answer are skipped.
func parseFlashcards(content string) []flashcard {
	lines := strings.Split(strings.ReplaceAll(content, "\r\n", "\n"), "\n")
	cards := []flashcard{}
	add := func(question, answer string) {
		question, answer = strings.TrimSpace(question), strings.TrimSpace(answer)
		if question != "" && answer != "" {
			cards = append(cards, newFlashcard(question, answer))
		}
	}
	for i := 0; i < len(lines); i++ {
		if detailsOpenLine.MatchString(lines[i]) && i+1 < len(lines) {
			match := summaryLine.FindStringSubmatch(lines[i+1])
			if match == nil {
				continue
			}
			// The answer runs to the </details> that closes this section; a
			// section folded inside it belongs to the answer.
			depth, end := 1, len(lines)
			for j := i + 2; j < len(lines); j++ {
				if detailsOpenLine.MatchString(lines[j]) {
					depth++
				} else if detailsCloseLine.MatchString(lines[j]) {
					depth--
					if depth == 0 {
						end = j
						break
					}
				}
			}
			add(html.UnescapeString(match[1]), strings.Join(lines[i+2:min(end, len(lines))], "\n"))
			i = end
			continue
		}
		if match := questionLine.FindStringSubmatch(lines[i]); match != nil && i+1 < len(lines) {
			answer := answerLine.FindStringSubmatch(lines[i+1])
			if answer == nil {
				continue
			}
			parts := []string{answer[1]}
			j := i + 2
			for ; j < len(lines) && strings.TrimSpace(lines[j]) != "" && !questionLine.MatchString(lines[j]); j++ {
				parts = append(parts, lines[j])
			}
			add(match[1], strings.Join(parts, "\n"))
			i = j - 1
		}
	}
	return cards
}
