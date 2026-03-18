const browser = globalThis.browser || globalThis.chrome;

document.addEventListener('DOMContentLoaded', () => {
  const tokenInput = document.getElementById('token');
  const saveBtn = document.getElementById('save');
  const status = document.getElementById('status');
  const modeOptions = document.querySelectorAll('.mode-option');

  // Load saved settings
  browser.storage.local.get(['ghToken', 'commentMode'], (data) => {
    if (data.ghToken) tokenInput.value = data.ghToken;
    if (data.commentMode) {
      modeOptions.forEach(opt => {
        const isSelected = opt.dataset.mode === data.commentMode;
        opt.classList.toggle('selected', isSelected);
        opt.querySelector('input[type="radio"]').checked = isSelected;
      });
    }
  });

  // Mode selection
  modeOptions.forEach(opt => {
    opt.addEventListener('click', () => {
      modeOptions.forEach(o => {
        o.classList.remove('selected');
        o.querySelector('input[type="radio"]').checked = false;
      });
      opt.classList.add('selected');
      opt.querySelector('input[type="radio"]').checked = true;
    });
  });

  // Save
  saveBtn.addEventListener('click', () => {
    const token = tokenInput.value.trim();
    const mode = document.querySelector('.mode-option.selected')?.dataset.mode || 'both';

    browser.storage.local.set({ ghToken: token, commentMode: mode }, () => {
      status.style.display = 'block';
      setTimeout(() => { status.style.display = 'none'; }, 2500);
    });
  });
});
