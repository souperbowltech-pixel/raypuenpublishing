/**
 * The Neighborhood Chronicles Book 2 graduation quiz, word for word from Ray's
 * Book 2 Parent's Guide (Rev. 12-15): four questions, 100 points each. A wrong
 * tap shows Ray's coaxing hint and the child tries again, so every child earns
 * all 400 points ("use the Coaxing Hint so they discover the right answer").
 * At 400 the color certificate unlocks. Ray calls the quiz a formality before
 * the download (15 Dec), so nothing is stored and nothing is checked on a server.
 */

export const POINTS_PER_QUESTION = 100;

export interface QuizQuestion {
  question: string;
  options: string[];
  /** Index into `options` of the right answer. */
  correct: number;
  hint: string;
}

export const BOOK2_QUIZ: QuizQuestion[] = [
  {
    question: "Which Bible verse is our Guiding Light that shows how our thoughts steer our choices?",
    options: ["Proverbs 23:7: \"For as he thinks in his heart, so is he.\"", "Only thinking about candy", "Never asking questions"],
    correct: 0,
    hint: "Remember the golden compass on Page 4? It says: \"For as he thinks in his heart...\"",
  },
  {
    question: "What did Daniel and his three friends ask to eat and drink during their 10-day palace test in Babylon?",
    options: ["Rich palace cakes and royal wine", "Simple garden food (vegetables) and pure water", "Nothing at all for ten days"],
    correct: 1,
    hint: "Think about Daniel 1:12: what grew in the garden and poured sparkling clear from the pitcher?",
  },
  {
    question: "How many times wiser did God make Daniel and his friends when they stood before King Nebuchadnezzar?",
    options: ["Two times wiser", "Five times wiser", "Ten times wiser!"],
    correct: 2,
    hint: "Count all the fingers on both of your hands. How many fingers is that?",
  },
  {
    question: "Which pure river did Jesus step into to be baptized, where our very next adventure (Book 3) takes place?",
    options: ["The Jordan River", "A swimming pool", "A muddy puddle"],
    correct: 0,
    hint: "Remember Sunny's spyglass on Page 24? It rhymes with \"Gordon\": the J_____ River!",
  },
];

export const BOOK2_TOTAL = BOOK2_QUIZ.length * POINTS_PER_QUESTION;

export const NC_BOOK2_CERTIFICATE_PDF = "/certificate/nc-book2-certificate.pdf";
export const NC_BOOK2_CERTIFICATE_PREVIEW = "/certificate/nc-book2-certificate-preview.jpg";
/** Shown on the download button; Ray's print file is large (checked against the file in a test). */
export const NC_BOOK2_CERTIFICATE_SIZE = "15 MB";
export const NC_BOOK2_CERTIFICATE_DOWNLOAD_NAME = "Neighborhood-Chronicles-Book-2-Certificate.pdf";
export const GRADUATION_BOOK2_PATH = "/graduation/book-2";

export interface QuizState {
  /** The question being answered; equal to the question count once finished. */
  index: number;
  points: number;
  /** The hint to show after a wrong tap on the current question, if any. */
  hint: string | null;
}

export const START: QuizState = { index: 0, points: 0, hint: null };

/** One tap on an answer. A right answer earns its points once and moves on; a wrong one shows the hint. */
export function answer(state: QuizState, choice: number, quiz: QuizQuestion[] = BOOK2_QUIZ): QuizState {
  const question = quiz[state.index];
  if (!question) return state;
  if (choice !== question.correct) return { ...state, hint: question.hint };
  return { index: state.index + 1, points: state.points + POINTS_PER_QUESTION, hint: null };
}

/** Back to the question before, taking its points off, so the score always matches the questions answered. */
export function back(state: QuizState): QuizState {
  if (state.index === 0) return { ...state, hint: null };
  return { index: state.index - 1, points: state.points - POINTS_PER_QUESTION, hint: null };
}

export function finished(state: QuizState, quiz: QuizQuestion[] = BOOK2_QUIZ): boolean {
  return state.index >= quiz.length;
}
