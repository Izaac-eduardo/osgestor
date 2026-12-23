process.once('message', ({buffer}) => {
  if (buffer[0] === 1) { setInterval(() => {}, 1000); return; }
  if (buffer[0] === 2) process.exit(1);
  const retained = [];
  while (true) retained.push(Array.from({length: 100000}, (_, i) => ({i, text: String(i)})));
});
