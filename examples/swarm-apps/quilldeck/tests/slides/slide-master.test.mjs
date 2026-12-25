/**
 * Unit tests for SlideMaster class.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { SlideMaster, createDefaultMaster } from '../../src/slides/slide-master.mjs';
import { ThemeRegistry, getTheme, applyThemeToMaster } from '../../src/slides/theme-registry.mjs';
import { LayoutType, PlaceholderType } from '../../src/slides/model.mjs';

// Test: New SlideMaster() creates default master with 5 layouts
test('New SlideMaster() creates default master with 5 layouts', () => {
  const master = new SlideMaster();
  
  assert.ok(master, 'SlideMaster should be instantiable');
  assert.ok(Array.isArray(master.layouts), 'layouts should be an array');
  assert.equal(master.layouts.length, 5, 'Should have 5 default layouts');
  
  const layoutIds = master.layouts.map(l => l.id);
  assert.ok(layoutIds.includes('title'), 'Should include title layout');
  assert.ok(layoutIds.includes('titleContent'), 'Should include titleContent layout');
  assert.ok(layoutIds.includes('twoColumn'), 'Should include twoColumn layout');
  assert.ok(layoutIds.includes('section'), 'Should include section layout');
  assert.ok(layoutIds.includes('blank'), 'Should include blank layout');
});

// Test: master.getLayout('title') returns layout with title+subtitle placeholders
test("master.getLayout('title') returns layout with title+subtitle placeholders", () => {
  const master = new SlideMaster();
  const titleLayout = master.getLayout('title');
  
  assert.ok(titleLayout, 'Title layout should exist');
  assert.equal(titleLayout.name, 'Title Slide', 'Layout name should be Title Slide');
  assert.ok(Array.isArray(titleLayout.placeholders), 'Should have placeholders array');
  
  const placeholderTypes = titleLayout.placeholders.map(p => p.type);
  assert.ok(placeholderTypes.includes('title'), 'Should have title placeholder');
  assert.ok(placeholderTypes.includes('subtitle'), 'Should have subtitle placeholder');
});

// Test: master.getLayoutByType returns correct layout for each LayoutType
test('master.getLayoutByType returns correct layout for each LayoutType', () => {
  const master = new SlideMaster();
  
  const titleLayout = master.getLayoutByType(LayoutType.title);
  assert.ok(titleLayout, 'Should get title layout by LayoutType.title');
  
  const titleContentLayout = master.getLayoutByType(LayoutType.titleContent);
  assert.ok(titleContentLayout, 'Should get titleContent layout by LayoutType.titleContent');
  
  const twoColumnLayout = master.getLayoutByType(LayoutType.twoColumn);
  assert.ok(twoColumnLayout, 'Should get twoColumn layout by LayoutType.twoColumn');
  
  const sectionLayout = master.getLayoutByType(LayoutType.section);
  assert.ok(sectionLayout, 'Should get section layout by LayoutType.section');
  
  const blankLayout = master.getLayoutByType(LayoutType.blank);
  assert.ok(blankLayout, 'Should get blank layout by LayoutType.blank');
});

// Test: slide.applyMaster(master) resolves placeholder positions from layout
test('slide.applyMaster(master) resolves placeholder positions from layout', () => {
  const master = new SlideMaster();
  const slide = {
    id: 'slide-1',
    layoutId: 'titleContent',
    placeholders: []
  };
  
  master.applyToSlide(slide);
  
  assert.ok(slide.placeholders, 'Slide should have placeholders');
  assert.equal(slide.placeholders.length, 2, 'Should have 2 placeholders');
  
  const titlePlaceholder = slide.placeholders.find(p => p.type === 'title');
  assert.ok(titlePlaceholder, 'Should have title placeholder');
  assert.equal(titlePlaceholder.x, 0.1, 'Title placeholder x should be 0.1');
  assert.equal(titlePlaceholder.y, 0.05, 'Title placeholder y should be 0.05');
  
  const bodyPlaceholder = slide.placeholders.find(p => p.type === 'body');
  assert.ok(bodyPlaceholder, 'Should have body placeholder');
  assert.equal(bodyPlaceholder.x, 0.1, 'Body placeholder x should be 0.1');
});

// Test: Theme change updates master background colour and placeholder font families
test('Theme change updates master background colour and placeholder font families', () => {
  const master = new SlideMaster();
  const registry = new ThemeRegistry();
  
  // Apply theme to master
  master.applyTheme('modern', registry);
  
  assert.equal(master.themeId, 'modern', 'Master should have themeId set');
  assert.ok(master._theme, 'Master should have _theme reference');
  assert.ok(master.fonts, 'Master should have fonts');
  assert.equal(master.fonts.heading, 'Inter', 'Heading font should be Inter from modern theme');
  assert.equal(master.fonts.body, 'Inter', 'Body font should be Inter from modern theme');
  
  // Check background color from theme (index 7 = BACKGROUND in ThemeColourIndex)
  assert.equal(master.background.type, 'solid', 'Background should be solid');
  assert.equal(master.background.color, '#E0F2FE', 'Background color should be from theme BACKGROUND index');
});

// Test: master.getPlaceholder returns correct placeholder by type
test('master.getPlaceholder returns correct placeholder by type', () => {
  const master = new SlideMaster();
  
  const titlePlaceholder = master.getPlaceholder('title', 'title');
  assert.ok(titlePlaceholder, 'Should get title placeholder');
  assert.equal(titlePlaceholder.type, 'title', 'Placeholder type should be title');
  
  const bodyPlaceholder = master.getPlaceholder('titleContent', 'body');
  assert.ok(bodyPlaceholder, 'Should get body placeholder');
  assert.equal(bodyPlaceholder.type, 'body', 'Placeholder type should be body');
});

// Test: master.getPlaceholdersByType returns all placeholders of a type
test('master.getPlaceholdersByType returns all placeholders of a type', () => {
  const master = new SlideMaster();
  
  const bodyPlaceholders = master.getPlaceholdersByType('twoColumn', 'body');
  assert.ok(Array.isArray(bodyPlaceholders), 'Should return array');
  assert.equal(bodyPlaceholders.length, 2, 'Two-column layout should have 2 body placeholders');
});

// Test: createDefaultMaster creates master with default settings
test('createDefaultMaster creates master with default settings', () => {
  const master = createDefaultMaster();
  
  assert.ok(master, 'Should create master');
  assert.equal(master.name, 'Default Master', 'Name should be Default Master');
  assert.equal(master.layouts.length, 5, 'Should have 5 layouts');
});

// Test: SlideMaster.toJSON returns serializable object
test('SlideMaster.toJSON returns serializable object', () => {
  const master = new SlideMaster();
  const json = master.toJSON();
  
  assert.ok(json, 'Should return object');
  assert.equal(json.id, master.id, 'ID should match');
  assert.equal(json.name, master.name, 'Name should match');
  assert.ok(Array.isArray(json.layouts), 'Layouts should be array');
});

// Test: SlideMaster.fromJSON creates master from JSON data
test('SlideMaster.fromJSON creates master from JSON data', () => {
  const master = new SlideMaster({
    id: 'test-master',
    name: 'Test Master',
    themeId: 'office'
  });
  
  const json = master.toJSON();
  const restored = SlideMaster.fromJSON(json);
  
  assert.equal(restored.id, 'test-master', 'ID should match');
  assert.equal(restored.name, 'Test Master', 'Name should match');
  assert.equal(restored.themeId, 'office', 'ThemeId should match');
});

// Test: master.applyToSlide applies background from master
test('master.applyToSlide applies background from master', () => {
  const master = new SlideMaster({
    background: { type: 'solid', color: '#FF0000' }
  });
  
  const slide = {
    id: 'slide-1',
    layoutId: 'blank'
  };
  
  master.applyToSlide(slide);
  
  assert.ok(slide.background, 'Slide should have background');
  assert.equal(slide.background.color, '#FF0000', 'Background color should match master');
});

// Test: master.applyToSlide applies theme to slide
test('master.applyToSlide applies theme to slide', () => {
  const master = new SlideMaster();
  master.applyTheme('office');
  
  const slide = {
    id: 'slide-1',
    layoutId: 'title'
  };
  
  master.applyToSlide(slide);
  
  assert.ok(slide._theme, 'Slide should have theme reference');
  assert.equal(slide.themeId, 'office', 'Slide should have themeId');
});

// Test: Blank layout has no placeholders
test('Blank layout has no placeholders', () => {
  const master = new SlideMaster();
  const blankLayout = master.getLayout('blank');
  
  assert.ok(blankLayout, 'Blank layout should exist');
  assert.equal(blankLayout.placeholders.length, 0, 'Blank layout should have no placeholders');
});

// Test: Section layout has footer placeholder
test('Section layout has footer placeholder', () => {
  const master = new SlideMaster();
  const sectionLayout = master.getLayout('section');
  
  const footerPlaceholder = sectionLayout.placeholders.find(p => p.type === 'footer');
  assert.ok(footerPlaceholder, 'Section layout should have footer placeholder');
});

// Test: Two-column layout has two body placeholders
test('Two-column layout has two body placeholders', () => {
  const master = new SlideMaster();
  const twoColumnLayout = master.getLayout('twoColumn');
  
  const bodyPlaceholders = twoColumnLayout.placeholders.filter(p => p.type === 'body');
  assert.equal(bodyPlaceholders.length, 2, 'Two-column layout should have 2 body placeholders');
  
  // Check they are positioned differently
  assert.notEqual(bodyPlaceholders[0].x, bodyPlaceholders[1].x, 'Body placeholders should be at different x positions');
});

// Test: Master background can be solid, gradient, or image
test('Master background can be solid, gradient, or image', () => {
  const solidMaster = new SlideMaster({
    background: { type: 'solid', color: '#FFFFFF' }
  });
  assert.equal(solidMaster.background.type, 'solid', 'Should accept solid background');
  
  const gradientMaster = new SlideMaster({
    background: { type: 'gradient', start: '#FFFFFF', end: '#000000', angle: 45 }
  });
  assert.equal(gradientMaster.background.type, 'gradient', 'Should accept gradient background');
  
  const imageMaster = new SlideMaster({
    background: { type: 'image', url: 'bg.jpg', position: 'cover', opacity: 0.8 }
  });
  assert.equal(imageMaster.background.type, 'image', 'Should accept image background');
});

// Test: Theme application updates placeholder font families
test('Theme application updates placeholder font families', () => {
  const master = new SlideMaster();
  const registry = new ThemeRegistry();
  
  master.applyTheme('creative', registry);
  
  assert.equal(master.fonts.heading, 'Montserrat', 'Heading font should be Montserrat from creative theme');
  assert.equal(master.fonts.body, 'Open Sans', 'Body font should be Open Sans from creative theme');
});