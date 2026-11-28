// Form utilities for reusable form handling logic
export function readForm(form) {
  const data = {};
  for (const element of form.elements) {
    if (element.name && !element.disabled) {
      if (element.type === 'checkbox') {
        data[element.name] = element.checked;
      } else if (element.type === 'radio') {
        if (element.checked) {
          data[element.name] = element.value;
        }
      } else {
        data[element.name] = element.value.trim();
      }
    }
  }
  return data;
}

export function applyErrors(form, errors) {
  let hasErrors = false;
  
  // Clear previous error states
  form.querySelectorAll('.field').forEach(field => {
    field.classList.remove('is-invalid');
  });
  
  // Apply new errors
  for (const [fieldName, message] of Object.entries(errors)) {
    const field = form.querySelector(`[name="${fieldName}"]`);
    if (field) {
      const fieldContainer = field.closest('.field');
      if (fieldContainer) {
        fieldContainer.classList.add('is-invalid');
      }
      
      const errorElement = form.querySelector(`#${fieldName}-error`);
      if (errorElement) {
        errorElement.textContent = message;
      }
      
      // Set accessibility attributes
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-describedby', `${fieldName}-error`);
      
      if (!hasErrors) {
        field.focus();
        hasErrors = true;
      }
    }
  }
  
  return !hasErrors;
}