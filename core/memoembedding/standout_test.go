package memoembedding

import (
	"math"
	"testing"

	"github.com/stretchr/testify/require"
)

// spreadScores returns count scores spaced evenly from low to high.
func spreadScores(count int, low, high float32) []float32 {
	scores := make([]float32, count)
	for i := range scores {
		scores[i] = low + (high-low)*float32(i)/float32(count-1)
	}
	return scores
}

func TestStandOutScore(t *testing.T) {
	require.True(t, math.IsInf(float64(standOutScore(spreadScores(standOutMinSample-1, 0.3, 0.4))), -1),
		"too few memos to judge a spread from")

	// A model that scores unrelated memos between 0.30 and 0.40: all of them pass MinScore.
	least := standOutScore(spreadScores(200, 0.30, 0.40))
	require.Greater(t, least, float32(0.40), "no unrelated memo stands out")
	require.Less(t, least, float32(0.55), "a memo that is clearly closer does")

	// A few related memos don't move the line much.
	withRelated := append(spreadScores(200, 0.30, 0.40), 0.7, 0.72, 0.75, 0.8)
	require.InDelta(t, least, standOutScore(withRelated), 0.01)

	// A model with low scores gets a low line: the line follows the model.
	low := standOutScore(spreadScores(200, 0.05, 0.15))
	require.InDelta(t, least-0.25, low, 0.001)

	// Memos that all score the same still leave room above them.
	same := standOutScore(spreadScores(50, 0.5, 0.5))
	require.Greater(t, same, float32(0.52))
	require.Less(t, same, float32(0.56))
}

func TestIndexRankLeavesOutMemosThatDoNotStandOut(t *testing.T) {
	// Thirty memos about other things, all 60 to 70 degrees from the query: 0.34 to 0.5 close, above the minimum.
	x := &index{identity: "m", vectors: map[int32][]float32{}}
	candidates := []int32{}
	for i := range 30 {
		angle := (60 + float64(i)/3) * math.Pi / 180
		memoID := int32(i + 1)
		x.vectors[memoID] = []float32{float32(math.Cos(angle)), float32(math.Sin(angle))}
		candidates = append(candidates, memoID)
	}
	query := []float32{1, 0}
	require.Empty(t, x.rank("m", query, candidates, 0.3), "a query about nothing in the memos finds nothing")

	// One memo about the query's subject is found, alone.
	x.vectors[100] = normalize([]float32{1, 0.2})
	require.Equal(t, []int32{100}, x.rank("m", query, append(candidates, 100), 0.3))
	require.Empty(t, x.rank("m", query, candidates, 0.3), "the line counts every memo, but only candidates are returned")
}
