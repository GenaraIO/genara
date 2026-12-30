/** Spring drops a query or form name no record has; unlike in JSON it has no setting to refuse one in a record. */
export const renderKnownParameters = (packageName: string): string => `package ${packageName}.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.lang.reflect.Parameter;
import java.lang.reflect.RecordComponent;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import org.springframework.beans.BeanUtils;
import org.springframework.core.ResolvableType;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.annotation.BindParam;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/** Answers 400 to a query or form with a name that the records of its handler do not have. */
@Component
class KnownParameters implements HandlerInterceptor, WebMvcConfigurer {
  @Override
  public void addInterceptors(InterceptorRegistry registry) {
    registry.addInterceptor(this);
  }

  @Override
  public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
    if (!(handler instanceof HandlerMethod method)) return true;
    List<ResolvableType> types =
        Arrays.stream(method.getMethodParameters())
            .filter(parameter -> parameter.hasParameterAnnotation(ModelAttribute.class))
            .map(ResolvableType::forMethodParameter)
            .toList();
    if (types.isEmpty()) return true;
    for (String name : request.getParameterMap().keySet()) {
      if (types.stream().noneMatch(type -> isKnown(type, name))) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }
    return true;
  }

  /** Follows a name like {@code lines[0].sku} through the records; what is no record takes any name. */
  private static boolean isKnown(ResolvableType type, String name) {
    ResolvableType current = type;
    for (String part : name.split("\\\\.", -1)) {
      if (!current.toClass().isRecord()) return true;
      int index = part.indexOf('[');
      current = findComponent(current.toClass(), index < 0 ? part : part.substring(0, index));
      if (current == null) return false;
      if (Collection.class.isAssignableFrom(current.toClass())) current = current.asCollection().getGeneric();
    }
    return true;
  }

  private static ResolvableType findComponent(Class<?> type, String name) {
    RecordComponent[] components = type.getRecordComponents();
    Parameter[] parameters = BeanUtils.getResolvableConstructor(type).getParameters();
    for (int i = 0; i < components.length; i++) {
      BindParam renamed = parameters[i].getAnnotation(BindParam.class);
      if (name.equals(renamed == null ? components[i].getName() : renamed.value())) return ResolvableType.forType(components[i].getGenericType());
    }
    return null;
  }
}
`;
