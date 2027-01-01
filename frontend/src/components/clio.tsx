import face from '../assets/clio-face.jpg';

/** Clio stands for the AI. Her face appears beside everything the AI decided or wrote, and nowhere else. */
export function ClioFace({ size = 36 }: { size?: number }) {
  return <img src={face} alt="Clio, the AI" width={size} height={size} className="cut-sm shrink-0" style={{ width: size, height: size }} />;
}
