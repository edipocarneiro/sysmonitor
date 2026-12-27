package com.monitorplatform.core.web;

import static org.assertj.core.api.Assertions.assertThat;

import com.monitorplatform.core.inventory.Environment;
import com.monitorplatform.core.inventory.EnvironmentType;
import com.monitorplatform.core.inventory.MonitoredSystem;
import com.monitorplatform.core.inventory.SystemCriticality;
import com.monitorplatform.core.inventory.SystemKind;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class InventoryControllerUnitTests {
    @Test
    void systemViewCombinesUrlAndDeploymentPortsWithoutDuplicates() {
        UUID organizationId = UUID.randomUUID();
        MonitoredSystem system = new MonitoredSystem(organizationId, "Orders", "orders",
                "Orders API", SystemCriticality.HIGH, SystemKind.API, "Commerce", null,
                "http://127.0.0.1:8383", "Java 21", Set.of());
        Environment production = new Environment(organizationId, system.getId(), "Production",
                EnvironmentType.PRODUCTION, "https://orders.example", null, null, null, null);

        InventoryController.SystemView view = InventoryController.SystemView.from(
                system, List.of(production), List.of(8383, 8080));

        assertThat(view.servicePorts()).containsExactly(443, 8080, 8383);
    }
}
