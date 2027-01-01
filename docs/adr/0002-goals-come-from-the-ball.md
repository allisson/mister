# Goals come from the ball, not from a drawn chance

A shot in the match engine has an aim, an error, a speed and a height. It is a goal when the ball crosses the line between the posts before anybody gets to it. The engine never draws whether a chance becomes a goal, so that what the user watches is what decided the match, and rebounds, deflections, blocks and woodwork need no rules of their own.

## Considered Options

- **Draw the result of each chance from its quality and then animate it**: simple to calibrate, but the picture would explain a result that was already decided.

## Consequences

- Goals cannot be set directly. Calibration changes what players do and how well, and measures the result over many matches.
- Every change to movement, passing or goalkeeping can change the number of goals, so the lab of phase 9 has to compare versions.
- The reduced and statistical simulations of other matches do draw scores, and have to be calibrated against this engine.
