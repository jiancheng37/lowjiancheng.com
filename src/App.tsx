import React from 'react';
import './styles/onebit.css';
import DitherPiano from './piano/DitherPiano';
import { TextFallback } from './TextFallback';

const App: React.FC = () => (
  <TextFallback>
    <DitherPiano />
  </TextFallback>
);

export default App;
