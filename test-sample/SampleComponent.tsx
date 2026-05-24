import React, { useState, useEffect, useMemo, useRef, useContext } from 'react';

// Sample context
const ThemeContext = React.createContext('light');

interface Props {
  title: string;
  initialCount?: number;
  onSave: (value: number) => void;
}

const SampleComponent = ({ title, initialCount = 0, onSave }: Props) => {
  // useState → ref()
  const [count, setCount] = useState(initialCount);
  const [name, setName] = useState('World');
  const [isVisible, setIsVisible] = useState(true);

  // useRef → ref()
  const inputRef = useRef<HTMLInputElement>(null);

  // useContext → inject()
  const theme = useContext(ThemeContext);

  // useEffect with empty deps → onMounted()
  useEffect(() => {
    console.log('Component mounted!');
    document.title = `${title} - Count: ${count}`;

    // Cleanup → onUnmounted()
    return () => {
      console.log('Component unmounted!');
    };
  }, []);

  // useEffect with deps → watch()
  useEffect(() => {
    document.title = `${title} - Count: ${count}`;
    onSave(count);
  }, [count, title]);

  // useMemo → computed()
  const doubleCount = useMemo(() => count * 2, [count]);
  const greeting = useMemo(() => `Hello, ${name}!`, [name]);

  // Regular functions → methods
  function increment() {
    setCount(count + 1);
  }

  function decrement() {
    setCount(count - 1);
  }

  function reset() {
    setCount(initialCount);
    setName('World');
  }

  function handleNameChange(e: React.ChangeEvent<HTMLInputElement>) {
    setName(e.target.value);
  }

  return (
    <div className={`container theme-${theme}`} style={{ padding: '20px' }}>
      <h1>{title}</h1>

      {isVisible && (
        <div className="card">
          <p>Count: {count}</p>
          <p>Double: {doubleCount}</p>
          <p>{greeting}</p>

          <div className="button-group">
            <button onClick={increment}>+ Increment</button>
            <button onClick={decrement}>- Decrement</button>
            <button onClick={reset}>Reset</button>
          </div>

          <input
            ref={inputRef}
            type="text"
            value={name}
            onChange={handleNameChange}
            placeholder="Enter your name"
          />
        </div>
      )}

      <button onClick={() => setIsVisible(!isVisible)}>
        {isVisible ? 'Hide' : 'Show'}
      </button>

      <ul>
        {['apple', 'banana', 'cherry'].map((fruit, index) => (
          <li key={index} className="fruit-item">
            {fruit}
          </li>
        ))}
      </ul>
    </div>
  );
};

export default SampleComponent;
