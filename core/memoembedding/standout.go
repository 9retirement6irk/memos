package memoembedding

import (
	"math"
	"slices"
)

// standOutMinSample is the fewest scores a spread is judged from. With fewer
// memos than this, only MinScore decides.
const standOutMinSample = 20

// standOutMinSpread keeps a spread from collapsing to nothing when most memos
// score the same, as memos with the same text do.
const standOutMinSpread = 0.01

// standOutScore returns the least score that stands out from how close a query
// is to memos in general. scores holds the query's closeness to every indexed
// memo; it is reordered.
//
// A fixed least closeness cannot fit every model: with some, texts that have
// nothing in common still score well above MinScore, so a query about nothing
// in the memos would return memos anyway. Most memos have nothing to do with a
// given query, so their scores show what "unrelated" looks like for this query
// and model: the median is the typical unrelated score, and the median distance
// from it (scaled to a standard deviation) is how far unrelated scores scatter.
// The highest of n unrelated scores is expected about sqrt(2 ln n) deviations
// above the median, so a memo counts as related only above that.
//
// The median and the distance from it ignore the related memos as long as they
// are a minority. A query most memos are about returns only the closest of
// them.
func standOutScore(scores []float32) float32 {
	n := len(scores)
	if n < standOutMinSample {
		return float32(math.Inf(-1))
	}
	slices.Sort(scores)
	center := median(scores)
	for i, score := range scores {
		scores[i] = float32(math.Abs(float64(score - center)))
	}
	slices.Sort(scores)
	// 1.4826 turns a median distance into the standard deviation of a normal spread.
	spread := max(1.4826*float64(median(scores)), standOutMinSpread)
	deviations := min(max(math.Sqrt(2*math.Log(float64(n))), 2.5), 4.5)
	return center + float32(deviations*spread)
}

// median returns the middle of sorted values, which must not be empty.
func median(sorted []float32) float32 {
	mid := len(sorted) / 2
	if len(sorted)%2 == 1 {
		return sorted[mid]
	}
	return (sorted[mid-1] + sorted[mid]) / 2
}
