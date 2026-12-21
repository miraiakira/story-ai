import { ScreenplayWorkspace } from '../features/screenplay/screenplay-workspace';
import './screenplay.css';

export default function Page() {
  return (
    <ScreenplayWorkspace
      demo={(process.env.AI_PROVIDER ?? 'mock') === 'mock'}
    />
  );
}
