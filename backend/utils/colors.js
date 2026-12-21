/** The colors a project can have. Dark text is readable on all of them. */
const COLORS = ['#ff8f70', '#ffcf4d', '#7cc7ff', '#7fdcb0', '#f7a8d8', '#c9b6ff'];
const colorOf = ({ color, project_id }) => color || COLORS[(project_id - 1) % COLORS.length];

module.exports = { COLORS, colorOf };
