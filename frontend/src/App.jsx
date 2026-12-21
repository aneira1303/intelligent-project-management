import { createTheme, StyledEngineProvider, ThemeProvider } from '@mui/material';
import { AuthProvider } from './context/AuthContext';
import { FeedbackProvider } from './context/FeedbackContext';
import AppRoutes from './routes/AppRoutes';

// Dialogs, drawers and menus take their colors from index.css, so they follow light and dark.
const theme = createTheme({
  palette: { primary: { main: '#2340e8' }, error: { main: '#c81e3a' } },
  typography: { fontFamily: "'Onest Variable', system-ui, sans-serif" },
  shape: { borderRadius: 12 },
  components: {
    MuiPaper: { styleOverrides: { root: { backgroundColor: 'var(--panel)', color: 'var(--ink)', backgroundImage: 'none' } } },
    MuiDialog: { styleOverrides: { paper: { borderRadius: 22 } } }, MuiPopover: { styleOverrides: { paper: { borderRadius: 18 } } },
    MuiBackdrop: { styleOverrides: { root: { '&:not(.MuiBackdrop-invisible)': { backgroundColor: '#14162b99' } } } },
    MuiIconButton: { styleOverrides: { root: { color: 'inherit' } } },
  },
});

export default function App() {
  return (
    <StyledEngineProvider injectFirst>
      <ThemeProvider theme={theme}><AuthProvider><FeedbackProvider><AppRoutes /></FeedbackProvider></AuthProvider></ThemeProvider>
    </StyledEngineProvider>
  );
}
