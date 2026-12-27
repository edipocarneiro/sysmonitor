UPDATE organizations
SET display_name = 'DemoWorks',
    updated_at = CURRENT_TIMESTAMP
WHERE display_name = 'Organização Inicial';
