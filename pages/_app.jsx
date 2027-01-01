import Head from 'next/head';
import '../src/index.css';
import 'react-datepicker/dist/react-datepicker.css';

export default function KrishnaPrintersApp({ Component, pageProps }) {
  return (
    <>
      <Head>
        <link rel="icon" type="image/png" href="/favicon.png" />
        <link rel="apple-touch-icon" href="/favicon.png" />
      </Head>
      <Component {...pageProps} />
    </>
  );
}
