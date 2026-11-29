package api

import (
	"html"
	"regexp"
	"strings"
)

// flashcard is one question and its answer, as a flashcard deck memo writes it.
type flashcard struct {
	Question string
	Answer   string
}

var (
	detailsOpenLine  = regexp.MustCompile(`^\s*<details(\s[^>]*)?>\s*$`)
	detailsCloseLine = regexp.MustCompile(`^\s*</details>\s*$`)
	summaryLine      = regexp.MustCompile(`^\s*<summary>(.*?)</summary>\s*$`)
	questionLine     = regexp.MustCompile(`^\s*Q:\s*(.*)$`)
	answerLine       = regexp.MustCompile(`^\s*A:\s*(.*)$`)
)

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
			cards = append(cards, flashcard{Question: question, Answer: answer})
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
