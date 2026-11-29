package ai

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestUsableWrongAnswers(t *testing.T) {
	require.Equal(t, []string{"Queequeg", "Starbuck", "Stubb"},
		usableWrongAnswers("Ishmael", []string{" Queequeg ", "ishmael", "", "Starbuck", "starbuck", "Stubb", "Flask"}))
	require.Equal(t, []string{}, usableWrongAnswers("Ahab", []string{"  AHAB ", ""}))
	require.Equal(t, []string{}, usableWrongAnswers("Ahab", nil))
}
