import { createApp } from 'vue';
import App from './App.vue';
import './styles/tokens.css';
import './styles/base.css';

async function bootstrap(): Promise<void> {
  if (
    import.meta.env.DEV &&
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('harness') === 'ui-foundation'
  ) {
    const { default: UiFoundationHarness } = await import('./harness/UiFoundationHarness.vue');
    createApp(UiFoundationHarness).mount('#app');
    return;
  }

  createApp(App).mount('#app');
}

void bootstrap();
