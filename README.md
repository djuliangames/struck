# Struck

Draw any shape, hit it, and hear what it would really sound like as a drum.

**Play it:** https://djuliangames.github.io/struck/

![Drums of different shapes, scattered with sand, joined by lines that mallets run along](preview.png)

The **Drums / Lines** switch sets what drawing makes.

- **Drums:** draw a loop on the empty table to add one. Bigger drums sound lower.
- **Lines:** draw a line from anywhere, even inside a drum. A mallet runs along it,
  there and back, hitting every drum it crosses. Longer lines take more beats. Hits
  are pulled to the nearest quarter beat.
- **Mallet points:** tap a line to choose it, then tap it again to add a point. Drag a
  point or an end to move it, and the line bends to follow. Remove deletes the chosen
  point, or the line if no point is chosen. A hollow point is over no drum, so it is
  silent. Until you edit its points, a line finds its own hits as the drums move.
- **Tap a drum** to hit it. Where you hit changes the sound. Slide for a run of hits.
- **Drag a drum by its rim**, with Drums chosen, to move it and change the beat.
- **Surprise me** makes up a new set of drums and lines.
- **Hold a tick in the strip** at the bottom to ring one frequency by itself and
  watch the sand find the parts of the skin that stay still.
- **In tune** tightens or slackens each drum until its lowest note is on one scale.
- **Record** saves a video with sound. **Share** copies a link that holds the whole
  table, beat and all. Nothing is uploaded for either.
- **Keys:** 1 to 9 play the drums, Space starts and stops, Delete removes the chosen
  drum or line, and Ctrl+Z or Cmd+Z undoes.

In 1966 Mark Kac asked, "Can one hear the shape of a drum?" The answer took until
1992. Click the question at the top of the page to hear it.

## What is real and what is not

The frequencies are the shape's own. `src/solver.js` solves the equation for an
ideal stretched skin with a fixed rim, on a grid fitted to your outline, and finds
the lowest 96 modes. The tests compare it with shapes whose exact answers are
known: every one of the 96 is within 1.5 cents for a circle and a square, where a
semitone is 100 cents. There are no recorded samples.

The rest is modelled by ear and eye:

- How long each frequency rings, and how a mallet spreads its energy among them.
- How much one drum sets off another. Drums do answer each other at frequencies they
  share, but the strength here is a guess.
- The echo of the room, which is fading noise and not a recording of a place.
- The air around the drum and the body under it, which are left out. A real drum
  has both, and they shift its lowest notes.
- The skin's movement, which is shown 70 times slower than it sounds.
- The sand, whose grains hop at random where the skin shakes. The patterns come
  out of that and are not drawn in, but grains stuck at the rim are scattered back
  so that the drum does not run out.

## Running it

There is no build step and there are no dependencies.

```sh
npm start   # serves the folder at http://localhost:8000
npm test    # needs a recent Node; written against version 26
```

| File | Job |
| --- | --- |
| `src/solver.js` | Outline in, frequencies and mode shapes out |
| `src/solver-pool.js`, `src/solver-worker.js` | Runs the solver in the background, a quick pass first |
| `src/physics.js` | Tuning, fading and mallet strikes |
| `src/resonator.js`, `src/audio.js` | Makes the sound on the audio thread |
| `src/drum.js`, `src/sand.js`, `src/view.js` | The moving skin, the sand and the table |
| `src/lines.js`, `src/clock.js` | Mallets, their lines and the beat |
| `src/surprise.js` | Makes up tables |
| `src/recorder.js` | Saves video clips |
| `src/partials.js` | The strip of frequencies |
| `src/outline.js`, `src/link.js` | Strokes to outlines, tables to links |
| `src/pair.js` | The two drums that sound the same |

## Sources

- M. Kac, "Can One Hear the Shape of a Drum?", *American Mathematical Monthly*, 1966.
- C. Gordon, D. Webb and S. Wolpert, "One Cannot Hear the Shape of a Drum",
  *Bulletin of the American Mathematical Society*, 1992.
- T. Driscoll, "Eigenmodes of Isospectral Drums", *SIAM Review*, 1997.
- F. Gibou, R. Fedkiw, L.-T. Cheng and M. Kang, "A Second-Order-Accurate Symmetric
  Discretization of the Poisson Equation on Irregular Domains",
  *Journal of Computational Physics*, 2002.

## License

MIT
